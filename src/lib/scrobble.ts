import { createHash } from "crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { artists, listenerSettings, songs } from "@/db/schema";

export type ScrobbleKind = "playing_now" | "single";

/** Validate a ListenBrainz user token and return its username. */
export async function validateListenBrainzToken(token: string) {
  const res = await fetch("https://api.listenbrainz.org/1/validate-token", {
    headers: { Authorization: "Token " + token },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { valid?: boolean; user_name?: string } | null;
  return data?.valid && typeof data.user_name === "string" ? data.user_name : null;
}

type SongMeta = { title: string; artist: string; durationSec: number };

async function songMeta(songId: string): Promise<SongMeta | null> {
  const [song] = await db
    .select({
      title: songs.title,
      durationSec: songs.durationSec,
      artist: artists.name,
    })
    .from(songs)
    .leftJoin(artists, eq(artists.id, songs.primaryArtistId))
    .where(eq(songs.id, songId))
    .limit(1);
  if (!song?.title || !song.artist) return null;
  return { title: song.title, artist: song.artist, durationSec: song.durationSec || 0 };
}

async function submitListenBrainz(userId: string, song: SongMeta, kind: ScrobbleKind) {
  try {
    const [settings] = await db
      .select({
        token: listenerSettings.listenbrainzToken,
        enabled: listenerSettings.scrobbleEnabled,
      })
      .from(listenerSettings)
      .where(eq(listenerSettings.userId, userId))
      .limit(1);
    if (!settings?.enabled || !settings.token) return false;
    const track_metadata = {
      artist_name: song.artist,
      track_name: song.title,
      additional_info: {
        media_player: "Groove",
        submission_client: "Groove",
        duration_ms: Math.round(song.durationSec * 1000),
      },
    };
    const payload =
      kind === "playing_now"
        ? { listen_type: "playing_now", payload: [{ track_metadata }] }
        : {
            listen_type: "single",
            payload: [{ listened_at: Math.floor(Date.now() / 1000), track_metadata }],
          };
    const res = await fetch("https://api.listenbrainz.org/1/submit-listens", {
      method: "POST",
      headers: {
        Authorization: "Token " + settings.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function lastfmConfigured() {
  return Boolean(process.env.LASTFM_API_KEY && process.env.LASTFM_API_SECRET);
}

function lastfmSign(params: Record<string, string>) {
  const secret = process.env.LASTFM_API_SECRET ?? "";
  const keys = Object.keys(params)
    .filter((key) => key !== "format" && key !== "callback" && key !== "api_sig")
    .sort();
  return createHash("md5")
    .update(keys.map((key) => key + params[key]).join("") + secret)
    .digest("hex");
}

async function lastfmCall(
  params: Record<string, string>,
  method: "GET" | "POST" = "GET",
  signal = AbortSignal.timeout(5000),
) {
  const body: Record<string, string> = {
    ...params,
    api_key: process.env.LASTFM_API_KEY ?? "",
    format: "json",
  };
  body.api_sig = lastfmSign(body);
  const encoded = new URLSearchParams(body).toString();
  const res =
    method === "GET"
      ? await fetch("https://ws.audioscrobbler.com/2.0/?" + encoded, { cache: "no-store", signal })
      : await fetch("https://ws.audioscrobbler.com/2.0/", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: encoded,
          cache: "no-store",
          signal,
        });
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !data || typeof data.error === "number") return null;
  return data;
}

export async function lastfmAuthUrl(callback: string) {
  if (!lastfmConfigured()) return null;
  const data = await lastfmCall({ method: "auth.gettoken" });
  if (typeof data?.token !== "string") throw Error("Last.fm is unavailable right now");
  return (
    "https://www.last.fm/api/auth/?" +
    new URLSearchParams({
      api_key: process.env.LASTFM_API_KEY ?? "",
      token: data.token,
      cb: callback,
    })
  );
}

export async function lastfmExchangeToken(token: string) {
  if (!lastfmConfigured() || !token) return null;
  const data = await lastfmCall({ method: "auth.getSession", token });
  const session = data?.session as { name?: string; key?: string } | undefined;
  if (!session?.name || !session.key) return null;
  return { name: session.name, key: session.key };
}

async function submitLastfm(userId: string, song: SongMeta, kind: ScrobbleKind) {
  try {
    const [settings] = await db
      .select({
        key: listenerSettings.lastfmSessionKey,
        enabled: listenerSettings.lastfmEnabled,
      })
      .from(listenerSettings)
      .where(eq(listenerSettings.userId, userId))
      .limit(1);
    if (!settings?.enabled || !settings.key || !lastfmConfigured()) return false;
    const params: Record<string, string> = {
      method: kind === "playing_now" ? "track.updateNowPlaying" : "track.scrobble",
      artist: song.artist,
      track: song.title,
      duration: String(Math.round(song.durationSec)),
      sk: settings.key,
    };
    if (kind === "single") params.timestamp = String(Math.floor(Date.now() / 1000));
    const data = await lastfmCall(params, "POST", AbortSignal.timeout(4000));
    return !!data;
  } catch {
    return false;
  }
}

/** Submit a now-playing or finished-listen event to every connected service. */
export async function submitScrobbles(userId: string, songId: string, kind: ScrobbleKind) {
  const song = await songMeta(songId);
  if (!song) return;
  await Promise.allSettled([submitListenBrainz(userId, song, kind), submitLastfm(userId, song, kind)]);
}
