import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { artists, songs } from "@/db/schema";

export type SpotifyTrack = {
  title: string;
  artists: string[];
  durationSec: number;
};
export type SpotifyPlaylist = { name: string; tracks: SpotifyTrack[] };

export function spotifyConfigured() {
  return Boolean(process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET);
}

export function parseSpotifyPlaylistId(input: string) {
  const value = input.trim();
  const match =
    /(?:playlist[/:]|spotify:playlist:)([A-Za-z0-9]{10,40})/.exec(value) ??
    /^([A-Za-z0-9]{22})$/.exec(value);
  return match?.[1] ?? null;
}

function normalize(value: string) {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/\s+[-–]\s+.*$/g, " ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

let cachedToken: { value: string; expires: number } | null = null;

async function spotifyToken() {
  if (cachedToken && cachedToken.expires > Date.now() + 30_000) return cachedToken.value;
  const id = process.env.SPOTIFY_CLIENT_ID!;
  const secret = process.env.SPOTIFY_CLIENT_SECRET!;
  const res = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(id + ":" + secret).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw Error("Spotify authentication failed");
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw Error("Spotify authentication failed");
  cachedToken = {
    value: data.access_token,
    expires: Date.now() + (Number(data.expires_in) || 3600) * 1000,
  };
  return data.access_token;
}

type SpotifyItem = {
  is_local?: boolean;
  track?: {
    name?: string;
    duration_ms?: number;
    artists?: { name?: string }[];
  } | null;
};

export async function fetchSpotifyPlaylist(id: string): Promise<SpotifyPlaylist> {
  const token = await spotifyToken();
  const headers = { Authorization: "Bearer " + token };
  const first = await fetch(`https://api.spotify.com/v1/playlists/${encodeURIComponent(id)}`, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (first.status === 404) throw Error("Playlist not found or not public");
  if (!first.ok) throw Error("Spotify is unavailable right now");
  const data = (await first.json()) as {
    name?: string;
    tracks?: { items?: SpotifyItem[]; next?: string | null };
  };
  let items: SpotifyItem[] = Array.isArray(data.tracks?.items) ? data.tracks.items : [];
  let next = data.tracks?.next ?? null;
  while (next && items.length < 500) {
    const page = await fetch(next, { headers, cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!page.ok) break;
    const body = (await page.json()) as { items?: SpotifyItem[]; next?: string | null };
    items = items.concat(Array.isArray(body.items) ? body.items : []);
    next = body.next ?? null;
  }
  const tracks = items
    .filter((item) => item && !item.is_local && item.track?.name)
    .map((item) => ({
      title: item.track!.name!.trim(),
      artists: (item.track!.artists ?? []).map((artist) => artist?.name?.trim()).filter(Boolean) as string[],
      durationSec: Math.round((item.track!.duration_ms ?? 0) / 1000),
    }))
    .slice(0, 500);
  return { name: (data.name || "Imported playlist").slice(0, 100), tracks };
}

type CatalogSong = {
  id: string;
  title: string;
  durationSec: number;
  artist: string;
  artists: string[];
};

/** Match Spotify tracks to Groove songs by normalized title and credited artist. */
export async function matchSpotifyTracks(tracks: SpotifyTrack[]) {
  const rows = await db
    .select({
      id: songs.id,
      title: songs.title,
      durationSec: songs.durationSec,
      artist: artists.name,
      artists: sql<string[]>`array(select a.name from song_artists sa join artists a on a.id=sa.artist_id where sa.song_id=${songs.id})`,
    })
    .from(songs)
    .leftJoin(artists, eq(artists.id, songs.primaryArtistId));
  const catalog: CatalogSong[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    durationSec: row.durationSec,
    artist: row.artist ?? "",
    artists: Array.isArray(row.artists) ? row.artists : [],
  }));
  const byTitleArtist = new Map<string, CatalogSong[]>();
  const byTitle = new Map<string, CatalogSong[]>();
  const add = (map: Map<string, CatalogSong[]>, key: string, song: CatalogSong) => {
    if (!key) return;
    const list = map.get(key);
    if (list) list.push(song);
    else map.set(key, [song]);
  };
  for (const song of catalog) {
    const title = normalize(song.title);
    add(byTitle, title, song);
    for (const artist of new Set([song.artist, ...song.artists]))
      add(byTitleArtist, title + "|" + normalize(artist), song);
  }
  const closest = (list: CatalogSong[], durationSec: number) =>
    list
      .slice()
      .sort(
        (a, b) =>
          Math.abs(a.durationSec - durationSec) - Math.abs(b.durationSec - durationSec),
      )[0];

  const matched: string[] = [];
  const seen = new Set<string>();
  const unmatched: string[] = [];
  for (const track of tracks) {
    const title = normalize(track.title);
    let pick: CatalogSong | undefined;
    if (title) {
      for (const artist of track.artists) {
        const found = byTitleArtist.get(title + "|" + normalize(artist));
        if (found?.length) {
          pick = closest(found, track.durationSec);
          break;
        }
      }
      if (!pick) {
        const found = byTitle.get(title);
        if (found?.length === 1) pick = found[0];
        else if (found?.length) {
          const near = found.filter(
            (song) => !track.durationSec || Math.abs(song.durationSec - track.durationSec) <= 15,
          );
          if (near.length === 1) pick = near[0];
        }
      }
    }
    if (!pick) {
      unmatched.push(track.artists[0] ? `${track.title} — ${track.artists[0]}` : track.title);
      continue;
    }
    if (!seen.has(pick.id)) {
      seen.add(pick.id);
      matched.push(pick.id);
    }
  }
  return { matched, unmatched };
}
