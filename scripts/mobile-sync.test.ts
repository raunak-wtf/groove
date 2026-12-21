import { test } from "node:test";
import assert from "node:assert/strict";
import {
  parseTrack,
  parseQueue,
  hydrate,
  approvedRecording,
} from "../src/lib/mobile-sync";
const track = {
  id: "yt:owv_LKJUpIs",
  artist: "Example",
  duration: 195,
  title: "Track",
};
const id = "80aa11fd-4513-4151-aac7-28bd69fc1030";
const snapshot = {
  tracks: [track, { id }, track],
  active: true,
  index: 2,
  position: 610000,
};

test("restores a mixed queue and the exact occurrence after a catalogue deletion", () => {
  const q = parseQueue(snapshot)!;
  assert.equal(q.position, 610000);
  const restored = hydrate(q.queue, [], new Set([track.id]), q.index);
  assert.equal(restored.index, 1);
  assert.equal(restored.songs.length, 2);
  assert.equal(restored.songs[1]?.liked, true);
  assert.equal(hydrate(q.queue, [], new Set(), 1).index, -1);
});
test("rejects malformed or unbounded snapshots", () => {
  for (const invalid of [
    { index: -1 },
    { index: 3 },
    { position: 1.5 },
    { position: 86400001 },
    { active: "yes" },
    { tracks: [] },
    { tracks: Array(101).fill(track) },
    { tracks: [track, track, { id: "yt:../unknown" }] },
  ])
    assert.equal(parseQueue({ ...snapshot, ...invalid }), null);
});
test("does not trust device audio, profile or artwork URLs", () => {
  assert.deepEqual(parseTrack({ id, audioFileId: "malicious" }), { id });
  assert.deepEqual(
    parseTrack({
      ...track,
      coverFileId: "https://example.org",
      userId: "another",
    }),
    track,
  );
  assert.equal(parseTrack({ ...track, duration: -1 }), null);
  assert.equal(parseTrack({ ...track, id: "yt:short" }), null);
});
test("catalogue publication requires explicit authorization and stored media IDs", () => {
  assert.equal(approvedRecording(track), null);
  assert.equal(approvedRecording({ ...track, audioFileId: "abc" }), null);
  assert.equal(
    approvedRecording({
      ...track,
      authorized: true,
      audioFileId: "https://example.org",
    }),
    null,
  );
  assert.equal(
    approvedRecording({
      ...track,
      authorized: true,
      audioFileId: "abc",
      avatarFileId: "../abc",
    }),
    null,
  );
  assert.equal(
    approvedRecording({
      ...track,
      authorized: true,
      audioFileId: "abc",
      album: " Album ",
    })?.album,
    "Album",
  );
});
