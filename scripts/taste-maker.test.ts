import { test } from "node:test";
import assert from "node:assert/strict";
import {
  weights,
  score,
  rankTaste,
  type TasteData,
  type TrackStats,
} from "../src/lib/taste-rank";
import { parseEvent, bucket } from "../src/lib/taste-events";
import type { SongDTO } from "../src/lib/types";
import type { TasteProfile } from "../src/lib/taste";
const song = (id: string, artist = id, genre = "Pop") =>
  ({
    id,
    title: id,
    primaryArtist: { id: artist, name: artist },
    artists: [],
    plays: 1,
    genre,
    createdAt: new Date().toISOString(),
    durationSec: 200,
  }) as unknown as SongDTO;
const profile: TasteProfile = {
  signals: { plays: 10, likes: 0, follows: 0 },
  playCounts: {},
  genres: { Pop: 1 },
  artists: {},
  computedAt: "",
};
const data: TasteData = {
  stats: [],
  times: [],
  trends: [],
  searches: [],
  next: [],
  preferences: [],
};
const stats = (
  id: string,
  overrides: Partial<TrackStats> = {},
): TrackStats => ({
  id,
  artist: id,
  genre: "Pop",
  duration: 200,
  plays: 1,
  age: 1,
  decay: 1,
  loops: 0,
  skips: 0,
  completion: 0,
  skip_age: null,
  session_skips: 0,
  starter: false,
  ...overrides,
});
test("weight presets are normalized and scores stay bounded", () => {
  for (const surface of ["home", "search", "queue"] as const) {
    assert.ok(
      Math.abs(weights[surface].reduce<number>((a, b) => a + b, 0) - 1) < 1e-8,
    );
    assert.equal(score(surface, Array(6).fill(0), 0.3), 0);
    assert.ok(score(surface, Array(6).fill(3)) <= 1);
  }
  assert.equal(score("queue", [0, 0, 0, 0, 1, 0]), 0.35);
  assert.equal(score("search", [0, 0, 0, 1, 0, 0]), 0.35);
});
test("time boundaries and completion-aware skips", () => {
  assert.deepEqual(
    [4, 5, 11, 12, 16, 17, 21, 22].map(bucket),
    [3, 0, 0, 1, 1, 2, 2, 3],
  );
  const e = {
    session: crypto.randomUUID(),
    id: crypto.randomUUID(),
    song: crypto.randomUUID(),
    at: Date.now(),
    seconds: 29,
    duration: 180,
    skip: true,
    hour: 12,
  };
  assert.equal((parseEvent(e) as { early: boolean }).early, true);
  assert.equal(
    (parseEvent({ ...e, seconds: 30 }) as { early: boolean }).early,
    false,
  );
  assert.equal(
    (parseEvent({ ...e, duration: 30 }) as { skipped: boolean }).skipped,
    false,
  );
  assert.equal(parseEvent({ ...e, query: "https://example.org/secret" }), null);
  assert.equal(parseEvent({ ...e, song: "bad" }), null);
});
test("queue follows transitions, recent plays and skips demote, search keeps exact titles", () => {
  const tracks = [song("a"), song("b")];
  const input = {
    ...data,
    next: [{ id: "b", n: 10 }],
    searches: [{ query: "b", song: "b", artist: null, age: 0 }],
  };
  assert.equal(rankTaste(tracks, profile, input, "queue", 2)[0].id, "b");
  assert.equal(
    rankTaste(tracks, profile, input, "search", 2, undefined, undefined, "a")[0]
      .id,
    "a",
  );
  assert.equal(rankTaste(tracks, profile, input, "search", 2)[0].id, "b");
  assert.equal(
    rankTaste(
      tracks,
      profile,
      { ...input, stats: [stats("b", { age: 0, skip_age: 0 })] },
      "queue",
      2,
    )[0].id,
    "a",
  );
});
test("same-session artist cooldown and cold genre selection", () => {
  const pool = [song("b", "x"), song("a")];
  assert.equal(
    rankTaste(
      pool,
      profile,
      {
        ...data,
        stats: [stats("z", { session_skips: 2, artist: "x", genre: "Other" })],
      },
      "home",
      2,
    )[0].id,
    "a",
  );
  assert.equal(
    rankTaste(
      [song("a"), song("b", "b", "Soul")],
      { ...profile, signals: { ...profile.signals, plays: 4 } },
      { ...data, preferences: ["soul"] },
      "home",
      2,
    )[0].id,
    "b",
  );
});
test("space artists, reserve discoveries per ten and keep hidden tracks out", () => {
  const pool = Array.from({ length: 30 }, (_, i) =>
    song(String(i), String(Math.floor(i / 3))),
  );
  const history = pool.slice(0, 27).map((s) => stats(s.id));
  const result = rankTaste(
    pool,
    { ...profile, feedback: { "0": { id: "0", hidden: true, bonus: 0 } } },
    { ...data, stats: history },
    "home",
    20,
  );
  assert.equal(result.length, 20);
  assert.ok(
    result.every(
      (s, i) =>
        s.id !== "0" &&
        !result
          .slice(Math.max(0, i - 3), i)
          .some((r) => s.primaryArtist.id === r.primaryArtist.id),
    ),
  );
  for (const i of [0, 10])
    assert.ok(result.slice(i, i + 10).some((s) => Number(s.id) >= 27));
});
