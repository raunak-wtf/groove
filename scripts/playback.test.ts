import assert from "node:assert/strict";
import test from "node:test";
import { activeLineIndex, looksSynced, parseLyrics } from "../src/lib/lrc";
import { createPlaybackClock, playableDuration } from "../src/lib/playback-clock";
import {
  fetchLyricsFromLrclib,
  selectCandidates,
  selectLyrics,
  resolveLyrics,
  ttmlToLrc,
} from "../src/lib/lyrics-server";
import { getLyrics, dropLyrics } from "../src/lib/lyrics-cache";
test("unbounded streams use catalog duration until real metadata arrives", () => {
  for (const unknown of [NaN, Infinity, -1, 0]) assert.equal(playableDuration(unknown, 180), 180);
  assert.equal(playableDuration(181.2, 180), 181.2);
  assert.equal(playableDuration(Infinity, NaN), 0);
});
test("clock publishes seeks in both directions and ignores invalid or redundant samples", () => {
  const clock = createPlaybackClock(),
    samples: number[] = [];
  const off = clock.subscribe(() => samples.push(clock.get()));
  for (const n of [7, 7, Infinity, NaN, -1, 46, 12, 0]) clock.set(n);
  off();
  clock.set(5);
  assert.deepEqual(samples, [7, 46, 12, 0]);
});
test("LRC detection stays consistent across songs, credits, repeated lines and seeks", () => {
  const raw = "Credits\n[00:03.25][00:20.250]A\n[00:12:00]B";
  for (let n = 0; n < 5; n++) assert.ok(looksSynced(raw));
  const lines = parseLyrics(raw, false);
  assert.deepEqual(
    [0, 3.24, 3.25, 12, 20.25, 4, 0].map((t) => activeLineIndex(lines, t)),
    [-1, -1, 1, 2, 3, 1, -1],
  );
  assert.equal(activeLineIndex(parseLyrics("Plain text", true), 25), -1);
});
test("offsets and inline word timestamps preserve line timing and readable text", () => {
  assert.deepEqual(parseLyrics("[offset:+250]\n[00:01.00]<00:01.00>One <00:01.5>two"), [
    {
      time: 0.75,
      text: "One two",
      words: [
        { time: 0.75, text: "One " },
        { time: 1.25, text: "two" },
      ],
    },
  ]);
  assert.equal(parseLyrics("[offset:-250]\n[00:01.00]One")[0].time, 1.25);
});
test("wrong-length recordings are skipped and provider failures do not count as misses", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () =>
    Response.json({ duration: 260, syncedLyrics: "[00:03]wrong" }),
  );
  assert.equal(await fetchLyricsFromLrclib("Title", "Artist", 183), null);
  request.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  await assert.rejects(fetchLyricsFromLrclib("Title", "Artist", 183));
});
test("concurrent lyric opens share a request and a temporary failure can be retried", async (t) => {
  const request = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  await Promise.all([getLyrics("fixture"), getLyrics("fixture")]);
  assert.equal(request.mock.callCount(), 1);
  request.mock.mockImplementation(async () => Response.json({ lyrics: "[00:01]one", synced: true }));
  assert.ok((await getLyrics("fixture"))?.synced);
  assert.equal(request.mock.callCount(), 2);
  dropLyrics("fixture");
});

const song = {
  title: 'Night Sky (From "Stars")',
  artist: "Singer",
  duration: 100,
  artists: ["Composer"],
};
const candidate = {
  trackName: "Night Sky",
  artistName: "Composer & Guest",
  duration: 100,
  syncedLyrics: "[00:01]A\n[00:13]B\n[00:33]C\n[01:10]D",
};
test("credit and version checks reject covers, alternate mixes and incomplete timing", () => {
  assert.equal(selectLyrics(song, [{ ...candidate, artistName: "Different Singer" }]), null);
  assert.equal(selectLyrics(song, [{ ...candidate, trackName: "Night Sky (Live)" }]), null);
  assert.equal(selectLyrics(song, [{ ...candidate, syncedLyrics: "[00:00]Only title" }]), null);
  assert.equal(selectLyrics(song, [{ ...candidate, duration: 140 }]), null);
  assert.ok(selectLyrics(song, [candidate])?.synced);
});
test("verified word timing outranks plain text and line-only versions", () => {
  const plus = {
    metadata: { title: "Night Sky", artist: "Singer", totalDuration: "1:40.0" },
    lyrics: [1000, 30000, 50000, 80000].map((time) => ({
      time,
      text: "one two",
      syllabus: [
        { time, text: "one " },
        { time: time + 250, text: "two" },
      ],
    })),
  };
  const hit = selectLyrics(
    song,
    [{ ...candidate, syncedLyrics: undefined, plainLyrics: "Example" }, candidate],
    plus,
  );
  assert.ok(hit?.words);
  assert.equal(hit.source, "lyricsplus");
  const lines = parseLyrics(hit.lyrics);
  assert.equal(lines[0].text, "one two");
  assert.deepEqual(
    lines[1].words?.map((w) => w.time),
    [30, 30.25],
  );
  assert.equal(
    selectLyrics(song, [candidate], { ...plus, metadata: { ...plus.metadata, totalDuration: "2:00" } })
      ?.source,
    "lrclib",
  );
});
test("an unavailable provider does not hide a timed result from another one", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) =>
    url.includes("/search") ? Response.json([candidate]) : new Response(null, { status: 503 }),
  );
  assert.equal((await resolveLyrics(song))?.source, "lrclib");
});

test("TTML word timing converts to enhanced LRC and survives parsing", () => {
  const ttml = `<tt><body>
    <p begin="16.372" end="19.566"><span begin="16.372" end="17.174">Meri</span> <span begin="17.174" end="18.565">bechainiyon</span> <span begin="18.565" end="19.566">ko</span></p>
    <p begin="20.402" end="25.744"><span begin="20.402" end="21.223">Chain</span> <span begin="21.223" end="22.004">mil</span> <span begin="22.072" end="25.744">jaaye</span></p>
    <p begin="26.185" end="33.985">Line only</p>
  </body></tt>`;
  const lrc = ttmlToLrc(ttml);
  assert.ok(lrc);
  const lines = parseLyrics(lrc!);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].text, "Meri bechainiyon ko");
  assert.deepEqual(
    lines[0].words?.map((word) => Math.round(word.time * 1000)),
    [16372, 17174, 18565],
  );
  assert.equal(lines[1].time, 20.402);
  assert.equal(lines[2].text, "Line only");
});
test("TTML lyrics are validated against the recording before selection", () => {
  const lrc =
    "[00:01.00]<00:01.00>one <00:01.50>two\n[00:13.00]<00:13.00>three <00:13.50>four\n[00:33.00]five\n[01:10.00]six";
  const ok = selectCandidates(song, [
    {
      lyrics: lrc,
      source: "lrcred",
      duration: 104,
      title: "Night Sky",
      artist: "Composer & Guest",
    },
  ]);
  assert.equal(ok?.source, "lrcred");
  assert.equal(ok?.words, true);
  assert.equal(
    selectCandidates(song, [
      {
        lyrics: lrc,
        source: "lrcred",
        duration: 104,
        title: "Night Sky",
        artist: "Someone Else",
      },
    ]),
    null,
  );
});
