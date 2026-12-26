import type { SongDTO } from "./types";
import type { TasteProfile } from "./taste";
import { similarity, type Features } from "./music-rank";
export const weights = {
  home: [0.25, 0.25, 0.15, 0.1, 0.1, 0.15],
  queue: [0.15, 0.3, 0.1, 0.05, 0.35, 0.05],
  search: [0.15, 0.1, 0.25, 0.35, 0.05, 0.1],
} as const;
type Surface = keyof typeof weights;
export type TrackStats = {
  id: string;
  plays: number;
  decay: number;
  age: number;
  completion: number;
  loops: number;
  starter: boolean;
  skips: number;
  skip_age: number | null;
  session_skips: number;
  genre: string;
  artist: string;
  duration: number;
};
export type TasteData = {
  stats: TrackStats[];
  searches: {
    query: string;
    song: string | null;
    artist: string | null;
    age: number;
  }[];
  next: { id: string; n: number }[];
  times: { genre: string; n: number }[];
  trends: { id: string; n: number; recent: number }[];
  preferences: string[];
};
const clamp = (x: number) => Math.max(0, Math.min(1, x));
export function score(surface: Surface, signals: number[], penalty = 0) {
  return clamp(
    weights[surface].reduce<number>(
      (sum, w, i) => sum + w * clamp(signals[i]),
      0,
    ) - penalty,
  );
}
export function rankTaste(
  pool: SongDTO[],
  profile: TasteProfile,
  data: TasteData,
  surface: Surface,
  limit: number,
  seed?: SongDTO,
  features?: Features,
  query = "",
) {
  const stats = new Map(data.stats.map((x) => [x.id, x])),
    trends = new Map(data.trends.map((x) => [x.id, x]));
  const next = new Map(data.next.map((x) => [x.id, x.n])),
    total = data.next.reduce((n, x) => n + x.n, 0) || 1;
  const times = new Map(data.times.map((x) => [x.genre, x.n])),
    peak = Math.max(1, ...times.values());
  const maxPlays = Math.log1p(Math.max(1, ...pool.map((s) => s.plays)));
  const maxDecay = Math.max(1, ...data.stats.map((s) => s.decay));
  let duration = 0,
    plays = 0;
  const cooldown = new Map<string, number>();
  for (const t of data.stats) {
    if (t.duration > 0) {
      duration += t.duration * t.plays;
      plays += t.plays;
    }
    for (const key of [t.artist, t.genre])
      if (key) cooldown.set(key, (cooldown.get(key) || 0) + t.session_skips);
  }
  const typical = duration / Math.max(1, plays);
  const cold =
    Math.max(
      profile.signals.plays,
      data.stats.reduce((n, s) => n + s.plays, 0),
    ) < 5;
  const top = new Set([
    ...data.preferences,
    ...Object.keys(profile.genres)
      .sort((a, b) => profile.genres[b] - profile.genres[a])
      .slice(0, 4),
  ]);
  const rows = pool
    .filter((s) => !profile.feedback?.[s.id]?.hidden)
    .map((s) => {
      const t = stats.get(s.id),
        artist = s.primaryArtist.id,
        genre = s.genre;
      const engagement =
        (s.liked ? 0.4 : 0) +
        0.3 * clamp((t?.completion || 0) / 0.85) +
        0.15 * clamp(Math.log1p(t?.loops || 0) / Math.log(6)) +
        (t?.starter ? 0.15 : 0);
      const context =
        0.35 * (profile.artists[artist] || 0) +
        0.3 * (profile.genres[genre] || 0) +
        0.15 *
          (typical && s.durationSec
            ? Math.exp(-Math.abs(typical - s.durationSec) / typical)
            : 0) +
        (0.2 * (times.get(genre) || 0)) / peak;
      const metadata =
        seed && features
          ? 0.65 * context + 0.35 * clamp(similarity(s, seed, features) / 5)
          : context;
      const familiarity = (t?.decay || 0) / maxDecay;
      let intent = 0;
      for (const h of data.searches) {
        const match =
          h.song === s.id || h.query === s.title.toLowerCase()
            ? 1
            : h.artist === artist ||
                h.query === s.primaryArtist.name.toLowerCase()
              ? 0.65
              : 0;
        intent = Math.max(intent, match * Math.exp((-Math.LN2 * h.age) / 4));
      }
      const flow = (next.get(s.id) || 0) / total;
      const trend = trends.get(s.id);
      const velocity = trend
        ? clamp(trend.recent / (2 + (2 * trend.n) / 15))
        : 0;
      const overall =
        (0.45 * Math.log1p(s.plays)) / maxPlays +
        0.35 * velocity +
        0.2 *
          Math.exp(
            -Math.max(0, Date.now() - Date.parse(s.createdAt)) / 2592000000,
          );
      const cooled = [artist, genre].some((k) => (cooldown.get(k) || 0) >= 2);
      const penalty =
        (cooled ? 0.2 : 0) +
        (t?.skip_age != null ? 0.35 * Math.exp(-t.skip_age / 2) : 0) +
        Math.min(0.15, (t?.skips || 0) * 0.025) +
        (surface !== "search" && t && t.age < 0.125 ? 0.55 : 0);
      const value = cold
        ? clamp(
            0.6 * overall +
              0.4 *
                (data.preferences.length
                  ? Number(data.preferences.includes(genre.toLowerCase()))
                  : profile.genres[genre] || 0) -
              penalty,
          )
        : score(
            surface,
            [engagement, metadata, familiarity, intent, flow, overall],
            penalty,
          );
      const title = s.title.toLowerCase(),
        q = query.trim().toLowerCase();
      const exact = q && title === q ? 2 : q && title.startsWith(q) ? 1 : 0;
      return {
        s,
        value,
        exact,
        artist,
        discovery:
          !t?.plays &&
          !profile.playCounts[s.id] &&
          (top.has(genre) || top.has(genre.toLowerCase())),
      };
    })
    .sort((a, b) => b.exact - a.exact || b.value - a.value);
  const out: SongDTO[] = [];
  const last = seed && surface === "queue" ? [seed.primaryArtist.id] : [];
  while (rows.length && out.length < limit) {
    const inject = surface === "home" && out.length % 10 === 7;
    let index = -1;
    for (let gap = 3; gap >= 0 && index < 0; gap--) {
      const allowed = (r: (typeof rows)[number]) =>
        (!gap || !last.slice(-gap).includes(r.artist)) &&
        (surface !== "search" || r.exact === rows[0].exact);
      if (inject) index = rows.findIndex((r) => allowed(r) && r.discovery);
      if (index < 0) index = rows.findIndex(allowed);
    }
    const [pick] = rows.splice(index, 1);
    out.push(pick.s);
    last.push(pick.artist);
  }
  return out;
}
