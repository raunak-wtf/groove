import assert from "node:assert/strict";
import test from "node:test";
import { rankMusic, lyricTerms, similarity, type Features } from "../src/lib/music-rank";
import type { SongDTO } from "../src/lib/types";
const profile = {
  genres: {},
  artists: {},
  playCounts: {},
  signals: { likes: 0, plays: 0, follows: 0 },
  computedAt: "",
};
const ob = { active: false, day: 5, totalDays: 5, ramp: 1, country: null };
function song(id: string, artist = id) {
  return {
    id,
    audioFileId: id,
    primaryArtist: { id: artist },
    genre: "",
    plays: 0,
    artists: [],
    liked: false,
  } as unknown as SongDTO;
}
const seed = song("a"),
  close = song("b"),
  far = song("c");
const features: Features = { sound: { a: [1, 1, 1], b: [1.05, 1, 1], c: [3, 5, 4] }, words: new Map() };
test("similar audio wins without genres, and excluded tracks stay out", () => {
  const result = rankMusic([seed, far, close], profile, ob, features, 10, ["a"], [seed], () => 0);
  assert.deepEqual(
    result.map((s) => s.id),
    ["b", "c"],
  );
});
test("lyrics work across scripts and exclude LRC timestamps", () => {
  const words = new Map([
    ["a", lyricTerms("[00:12.20] amber नदी shore")],
    ["b", lyricTerms("shore नदी amber")],
  ]);
  assert.equal(words.get("a")?.size, 3);
  assert.ok(similarity(seed, close, { sound: {}, words }) > similarity(seed, far, { sound: {}, words }));
});
test("artist preferences personalize results and adjacent artists vary", () => {
  const result = rankMusic(
    [far, seed, song("d", "a")],
    { ...profile, artists: { a: 1 } },
    ob,
    { sound: {}, words: new Map() },
    3,
    [],
    [],
    () => 0,
  );
  assert.deepEqual(
    result.map((s) => s.id),
    ["a", "c", "d"],
  );
});
test("replays are damped and small libraries can run out", () => {
  assert.equal(
    rankMusic([seed, far], { ...profile, playCounts: { a: 4 } }, ob, features, 1, [], [], () => 0)[0].id,
    "c",
  );
  assert.deepEqual(
    rankMusic([seed], profile, ob, features, 10, ["a"], [], () => 0),
    [],
  );
});
