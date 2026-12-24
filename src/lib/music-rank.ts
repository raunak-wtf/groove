import type { SongDTO } from "./types";
import type { TasteProfile, OnboardingState } from "./taste";

export type Features = { sound: Record<string, number[]>; words: Map<string, Set<string>> };

export function lyricTerms(text: string) {
  return new Set(
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\[[^\]]{0,80}\]/g, " ")
      .match(/[\p{L}\p{M}]{3,}/gu)
      ?.filter((t) => !common.has(t))
      .slice(0, 600),
  );
}
const common = new Set(
  "the and for that this with you your are was have from what when like just but all nahi hai hain mein bhi aur toh mera meri tere".split(
    " ",
  ),
);

export function similarity(a: SongDTO, b: SongDTO, f: Features) {
  const x = f.sound[a.audioFileId],
    y = f.sound[b.audioFileId];
  let score = 0;
  if (x && y) {
    const distance =
      x.reduce((sum, v, i) => sum + Math.min(4, ((v - y[i]) / ([0.6, 0.9, 0.35][i] ?? 0.08)) ** 2), 0) /
      x.length;
    score += 3.2 * Math.exp(-distance);
  }
  const left = f.words.get(a.id),
    right = f.words.get(b.id);
  if (left?.size && right?.size) {
    let shared = 0;
    const smaller = left.size <= right.size ? left : right;
    const larger = smaller === left ? right : left;
    for (const word of smaller) if (larger.has(word)) shared++;
    score += Math.min(2.5, (8 * shared) / Math.sqrt(left.size * right.size));
  }
  if (a.primaryArtist.id === b.primaryArtist.id) score += 1.35;
  else if (a.artists.some((x) => b.artists.some((y) => x.id === y.id))) score += 0.9;
  if (a.genre && a.genre === b.genre) score += 1.2;
  return score;
}

export function rankMusic(
  candidates: SongDTO[],
  profile: TasteProfile,
  ob: OnboardingState,
  features: Features,
  limit: number,
  excluded: string[],
  seeds: SongDTO[],
  random = Math.random,
) {
  const skip = new Set(excluded);
  const played = profile.playCounts ?? {};
  const favorites = candidates
    .filter((s) => s.liked || played[s.id])
    .sort((a, b) => Number(b.liked) - Number(a.liked) || (played[b.id] ?? 0) - (played[a.id] ?? 0))
    .slice(0, 6);
  const pool = candidates
    .filter(
      (s) =>
        !skip.has(s.id) &&
        !profile.feedback?.[s.id]?.hidden &&
        (s.durationSec !== 0 || features.sound[s.audioFileId]),
    )
    .map((song) => {
      const artist = song.primaryArtist.id;
      const personal =
        2.5 * (profile.artists[artist] ?? 0) +
        2 * (profile.genres[song.genre] ?? 0) +
        Math.max(0, ...song.artists.map((a) => profile.artists[a.id] ?? 0));
      const related = (refs: SongDTO[]) => {
        let best = 0;
        for (const ref of refs) {
          if (ref.id !== song.id) best = Math.max(best, similarity(song, ref, features));
        }
        return best;
      };
      const score =
        (profile.feedback?.[song.id]?.bonus ?? 0) +
        Math.max(0.4, ob.ramp) * personal +
        related(favorites) * 0.6 +
        related(seeds) * 1.3 +
        (ob.country && song.primaryArtist.country === ob.country ? (ob.active ? 1.5 : 0.4) : 0) +
        0.32 * Math.log1p(song.plays) +
        random() * 1.4 -
        Math.min(2.5, Math.log1p(played[song.id] ?? 0));
      return { song, score };
    });
  const picked: SongDTO[] = [];
  const counts = new Map<string, number>();
  while (pool.length && picked.length < limit) {
    const last = picked.at(-1)?.primaryArtist.id ?? seeds[0]?.primaryArtist.id;
    let best = -Infinity,
      index = 0;
    pool.forEach(({ song, score }, i) => {
      const id = song.primaryArtist.id;
      const adjusted = score - (counts.get(id) ?? 0) * 2 - (id === last ? 3 : 0);
      if (adjusted > best) {
        best = adjusted;
        index = i;
      }
    });
    const { song } = pool.splice(index, 1)[0];
    picked.push(song);
    counts.set(song.primaryArtist.id, (counts.get(song.primaryArtist.id) ?? 0) + 1);
  }
  return picked;
}

// Stable shuffle for a listener and calendar period. Feedback can still change rankings.
export function mixRandom(listener: string, period: "day" | "week", now = Date.now()) {
  const days = Math.floor(now / 86400000);
  const date = period === "day" ? days : Math.floor((days + 3) / 7);
  let state = 0;
  for (const c of listener + ":" + period + ":" + date)
    state = (Math.imul(state, 31) + c.charCodeAt(0)) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
