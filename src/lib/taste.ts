import { candidatesFor,tasteData } from "./taste-data";
import { rankTaste } from "./taste-rank";
import { signals } from "./signals";
import { readFile } from "node:fs/promises";
import { lyricTerms, rankMusic, type Features } from "./music-rank";
import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  artists,
  follows,
  likes,
  plays,
  songArtists,
  songs,
  tasteProfiles,
  user,
} from "@/db/schema";
import { attachUserFlags, listSongsShared } from "@/lib/queries";
import { cached, invalidate } from "@/lib/server-cache";
import type { SongDTO } from "@/lib/types";

/**
 * Taste profile — a small Spotify-style affinity model.
 *
 * Signals and weights:
 *   like      → +3.0 to the song's genre + primary artist (+1.5 featured)
 *   play      → +1.0 per play (capped at 5 per song; ×0.5 if last play > 14 days old)
 *   follow    → +4.0 to the artist, +2.0 to their genre
 * Like scores decay to ×0.7 when older than 30 days. Every dimension is
 * normalized to 0..1 so recommendations can combine them cleanly.
 */

const FRESH_MS = 15 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const ONBOARDING_DAYS = 5;

export interface TasteProfile {
  feedback?:Awaited<ReturnType<typeof signals>>;
  genres: Record<string, number>;
  artists: Record<string, number>;
  /** per-song play counts by this user — feeds recommendation damping
   *  without an extra query at recommendation time */
  playCounts: Record<string, number>;
  signals: { likes: number; plays: number; follows: number };
  computedAt: string;
}

export interface OnboardingState {
  active: boolean;
  day: number; // 1..5
  totalDays: number;
  country: string | null;
  /** 0 → 1 over the onboarding window; how much the feed is personalized */
  ramp: number;
}

export function hasTaste(p: TasteProfile): boolean {
  return p.signals.likes + p.signals.plays + p.signals.follows > 0;
}

/**
 * The 5-day ramp: brand-new accounts get region + popularity driven
 * discovery, and personalization blends in gradually — reaching full
 * taste-based recommendations on day 5.
 */
export function onboardingState(createdAt: Date, profile: TasteProfile, country: string | null): OnboardingState {
  const days = (Date.now() - createdAt.getTime()) / DAY;
  const ramp = Math.max(0, Math.min(days / ONBOARDING_DAYS, 1));
  const active = days < ONBOARDING_DAYS || !hasTaste(profile);
  return {
    active,
    day: Math.min(Math.floor(days) + 1, ONBOARDING_DAYS),
    totalDays: ONBOARDING_DAYS,
    country,
    ramp: hasTaste(profile) ? ramp : 0,
  };
}

export async function computeProfile(userId: string, invalidateCached = true): Promise<TasteProfile> {
  const now = Date.now();

  const [likeRows, playRows, followRows] = await Promise.all([
    db
      .select({
        songId: likes.songId,
        genre: songs.genre,
        primaryArtistId: songs.primaryArtistId,
        createdAt: likes.createdAt,
      })
      .from(likes)
      .innerJoin(songs, eq(songs.id, likes.songId))
      .where(eq(likes.userId, userId)),
    db
      .select({
        songId: plays.songId,
        count: sql<number>`count(*)::int`,
        last: sql<string>`max(${plays.playedAt})`,
        genre: songs.genre,
        primaryArtistId: songs.primaryArtistId,
      })
      .from(plays)
      .innerJoin(songs, eq(songs.id, plays.songId))
      .where(eq(plays.userId, userId))
      .groupBy(plays.songId, songs.genre, songs.primaryArtistId),
    db
      .select({ artistId: follows.artistId, genre: artists.genre })
      .from(follows)
      .innerJoin(artists, eq(artists.id, follows.artistId))
      .where(eq(follows.userId, userId)),
  ]);

  // featured artists for every song the user engaged with
  const engagedSongIds = [
    ...new Set([...likeRows.map((l) => l.songId), ...playRows.map((p) => p.songId)]),
  ];
  const featuredRows = engagedSongIds.length
    ? await db
        .select({ songId: songArtists.songId, artistId: songArtists.artistId })
        .from(songArtists)
        .where(inArray(songArtists.songId, engagedSongIds))
    : [];
  const featuredBy = new Map<string, string[]>();
  for (const f of featuredRows) {
    if (!featuredBy.has(f.songId)) featuredBy.set(f.songId, []);
    featuredBy.get(f.songId)!.push(f.artistId);
  }

  const genres: Record<string, number> = {};
  const artistW: Record<string, number> = {};
  const bumpGenre = (g?: string | null, w = 0) => {
    if (g && g.trim()) genres[g] = (genres[g] ?? 0) + w;
  };
  const bumpArtist = (id?: string | null, w = 0) => {
    if (id) artistW[id] = (artistW[id] ?? 0) + w;
  };

  for (const l of likeRows) {
    const w = now - l.createdAt.getTime() > 30 * DAY ? 2.1 : 3;
    bumpGenre(l.genre, w);
    bumpArtist(l.primaryArtistId, w);
    for (const fid of featuredBy.get(l.songId) ?? []) bumpArtist(fid, w * 0.5);
  }
  for (const p of playRows) {
    const recent = now - new Date(p.last).getTime() <= 14 * DAY;
    const w = Math.min(p.count, 5) * (recent ? 1 : 0.5);
    bumpGenre(p.genre, w);
    bumpArtist(p.primaryArtistId, w);
    for (const fid of featuredBy.get(p.songId) ?? []) bumpArtist(fid, w * 0.5);
  }
  for (const f of followRows) {
    bumpArtist(f.artistId, 4);
    bumpGenre(f.genre, 2);
  }

  // normalize each dimension to 0..1
  const maxG = Math.max(0, ...Object.values(genres));
  const maxA = Math.max(0, ...Object.values(artistW));
  if (maxG > 0) for (const k of Object.keys(genres)) genres[k] = genres[k] / maxG;
  if (maxA > 0) for (const k of Object.keys(artistW)) artistW[k] = artistW[k] / maxA;

  const profile: TasteProfile = {
    genres,
    artists: artistW,
    playCounts: Object.fromEntries(playRows.map((p) => [p.songId, p.count])),
    signals: {
      likes: likeRows.length,
      plays: playRows.reduce((a, p) => a + p.count, 0),
      follows: followRows.length,
    },
    computedAt: new Date().toISOString(),
  };

  await db
    .insert(tasteProfiles)
    .values({ userId, profile, computedAt: new Date() })
    .onConflictDoUpdate({
      target: tasteProfiles.userId,
      set: { profile, computedAt: new Date() },
    });
  // the fresher profile invalidates the combined user+profile memory cache
  if (invalidateCached) await invalidate(`userprofile:${userId}`);

  return profile;
}

/** Cached profile; recomputed at most every 15 minutes. */
export async function getFreshProfile(userId: string): Promise<TasteProfile> {
  const [row] = await db
    .select()
    .from(tasteProfiles)
    .where(eq(tasteProfiles.userId, userId))
    .limit(1);
  if (row && Date.now() - row.computedAt.getTime() < FRESH_MS) {
    const p = row.profile as TasteProfile;
    return { ...p, playCounts: p.playCounts ?? {} };
  }
  return computeProfile(userId);
}

/** One roundtrip: user row + cached taste profile. In-memory cached 5 min. */
export async function getUserWithProfile(
  userId: string,
): Promise<{ createdAt: Date; country: string | null; profile: TasteProfile }> {
  return cached(`userprofile:${userId}`, 5 * 60 * 1000, async () => {
    const [row] = await db
      .select({
        createdAt: user.createdAt,
        country: user.country,
        profile: tasteProfiles.profile,
        computedAt: tasteProfiles.computedAt,
      })
      .from(user)
      .leftJoin(tasteProfiles, eq(tasteProfiles.userId, user.id))
      .where(eq(user.id, userId))
      .limit(1);

    const fresh =
      row?.profile && row.computedAt && Date.now() - row.computedAt.getTime() < FRESH_MS
        ? ({ ...(row.profile as TasteProfile), playCounts: (row.profile as TasteProfile).playCounts ?? {} } as TasteProfile)
        : await computeProfile(userId, false);

    return {
      createdAt: row?.createdAt ?? new Date(),
      country: row?.country ?? null,
      profile: fresh,
    };
  });
}

// Keep lyrics on the server. The sample index is optional and generated
// out of band by npm run index:sound, never in a playback request.
let featureCache:{until:number; key:string; value:Promise<Features>}|undefined;
export function featuresFor(candidates:SongDTO[]):Promise<Features>{
  const ids=candidates.filter(s=>s.hasLyrics).map(s=>s.id).sort();
  const key=ids.join(",");
  if(featureCache?.key===key && featureCache.until>Date.now())return featureCache.value;
  const value=Promise.all([
    readFile("data/sound-v1.json","utf8").then(t=>JSON.parse(t) as Record<string,number[]>).catch(()=>({})),
    ids.length?db.select({id:songs.id,text:sql<string>`left(${songs.lyrics},6000)`}).from(songs).where(inArray(songs.id,ids)):[],
  ]).then(([sound,rows])=>({sound,words:new Map(rows.map(r=>[r.id,lyricTerms(r.text??"")]))}));
  featureCache={key,until:Date.now()+60000,value};
  void value.catch(() => { if (featureCache?.value === value) featureCache = undefined; });
  return value;
}

export async function recommendSongs(userId:string,limit:number,excludeIds:string[],seed?:string,params=new URLSearchParams()){
  const [{createdAt,country,profile},data]=await Promise.all([
    getUserWithProfile(userId),tasteData(userId,params,seed).catch(()=>null)
  ]);
  const candidates=data?await candidatesFor(profile,data,seed):await listSongsShared({sort:"popular",limit:300});
  const [flagged,features,feedback]=await Promise.all([attachUserFlags(userId,candidates),featuresFor(candidates),signals(userId)]);
  const ob=onboardingState(createdAt,profile,country);
  const seeds=flagged.filter(s=>s.id===seed);
  if(data)return {songs:rankTaste(flagged.filter(s=>s.id!==seed&&!excludeIds.includes(s.id)),{...profile,feedback},data,"queue",limit,seeds[0],features),profile};
  return {songs:rankMusic(flagged,{...profile,feedback},ob,features,limit,seed?[...excludeIds,seed]:excludeIds,seeds),profile};
}

/** Top genres + artists for UI chips (from a precomputed profile — no recompute). */
export async function tasteSummaryFromProfile(profile: TasteProfile, known = new Map<string, string>()) {
  const topGenres = Object.entries(profile.genres)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, score]) => ({ name, score: Math.round(score * 100) }));
  const artistIds = Object.entries(profile.artists)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([id]) => id);
  const missing = artistIds.filter((id) => !known.has(id));
  const topArtists = missing.length
    ? await db
        .select({ id: artists.id, name: artists.name })
        .from(artists)
        .where(inArray(artists.id, missing))
    : [];
  for (const id of artistIds) if (known.has(id)) topArtists.push({ id, name: known.get(id)! });
  const order = new Map(artistIds.map((id, i) => [id, i]));
  return {
    genres: topGenres,
    artists: topArtists.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)),
    signals: profile.signals,
    updatedAt: profile.computedAt,
  };
}

/** Top genres + artists for UI chips. */
export async function tasteSummary(userId: string) {
  const profile = await getFreshProfile(userId);
  return tasteSummaryFromProfile(profile);
}
