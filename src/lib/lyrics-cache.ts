/**
 * Persistent client-side lyrics cache.
 *
 * Refresh lyrics after an hour so corrected timestamps replace old copies.
 *   • in memory for the session
 *   • in localStorage across sessions (LRU-capped)
 * "Not found" results are cached too (with a short TTL) so opening the
 * lyrics panel for a lyric-less song never re-hammers the API.
 */

export interface LyricsData {
  lyrics: string | null;
  synced: boolean;
  source: string | null;
}

const LS_PREFIX = "groove-lyrics-v2:";
const HIT_TTL_MS = 60 * 60 * 1000;
const MAX_ENTRIES = 400;
const MISS_TTL_MS = 30 * 60 * 1000; // re-try "no lyrics" answers after 30 min

const mem = new Map<string, LyricsData & { at: number }>();

function readLs(songId: string): (LyricsData & { at: number }) | null {
  try {
    const raw = localStorage.getItem(LS_PREFIX + songId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LyricsData & { at: number };
    if (!parsed || typeof parsed.at !== "number") return null;
    // Expired positive and negative entries are both retried.
    if (Date.now() - parsed.at > (parsed.lyrics ? HIT_TTL_MS : MISS_TTL_MS)) {
      localStorage.removeItem(LS_PREFIX + songId);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeLs(songId: string, data: LyricsData) {
  try {
    localStorage.setItem(LS_PREFIX + songId, JSON.stringify({ ...data, at: Date.now() }));
    evictIfNeeded();
  } catch {
    /* quota — drop the oldest and move on */
    try {
      evictIfNeeded(true);
    } catch {
      /* non-fatal */
    }
  }
}

function evictIfNeeded(force = false) {
  const ids: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(LS_PREFIX)) ids.push(k.slice(LS_PREFIX.length));
  }
  if (ids.length <= MAX_ENTRIES && !force) return;
  const entries = ids.map((id) => ({ id, at: readLs(id)?.at ?? 0 })).sort((a, b) => a.at - b.at); // oldest first
  const excess = force ? Math.ceil(entries.length / 4) : entries.length - MAX_ENTRIES;
  for (const e of entries.slice(0, Math.max(0, excess))) {
    try {
      localStorage.removeItem(LS_PREFIX + e.id);
    } catch {
      /* ignore */
    }
  }
}

/** Cached lyrics for this song, or null when we've never asked. */
export function peekLyrics(songId: string): LyricsData | null {
  const m = mem.get(songId);
  if (m) {
    if (Date.now() - m.at > (m.lyrics ? HIT_TTL_MS : MISS_TTL_MS)) {
      mem.delete(songId);
      return null;
    }
    return m;
  }
  const ls = readLs(songId);
  if (ls) {
    mem.set(songId, ls);
    return ls;
  }
  return null;
}

function store(songId: string, data: LyricsData) {
  const wrapped = { ...data, at: Date.now() };
  mem.set(songId, wrapped);
  writeLs(songId, data);
}

/** Cache-first lyrics fetch — the network is only hit on a true miss. */
const pending = new Map<string, Promise<LyricsData | null>>();
export async function getLyrics(songId: string): Promise<LyricsData | null> {
  const hit = peekLyrics(songId);
  if (hit) return hit;
  const inflight = pending.get(songId);
  if (inflight) return inflight;
  const request = fetchLyrics(songId)
    .then((data) => {
      if (data && pending.get(songId) === request) store(songId, data);
      return data;
    })
    .finally(() => {
      if (pending.get(songId) === request) pending.delete(songId);
    });
  pending.set(songId, request);
  return request;
}
async function fetchLyrics(songId: string) {
  try {
    const response = await fetch(`/api/songs/${songId}/lyrics`);
    if (!response.ok) return null;
    const res = await response.json();
    const data: LyricsData = {
      lyrics: res?.lyrics ?? null,
      synced: !!res?.synced,
      source: res?.source ?? null,
    };

    return data;
  } catch {
    return null; // offline / error — not cached, retried on next open
  }
}

/** Drop a song's cached lyrics (admin edited them / force refresh). */
export function dropLyrics(songId: string) {
  pending.delete(songId);
  mem.delete(songId);
  try {
    localStorage.removeItem(LS_PREFIX + songId);
  } catch {
    /* ignore */
  }
}
