import { test } from "node:test";
import assert from "node:assert/strict";
import { musicTrack, mergeTracks, playbackUrl } from "../src/lib/music-source";

const remote = musicTrack({ id: "dQw4w9WgXcQ", title: "Song", artist: "Artist", duration: 213 });
test("external IDs route to the music engine, local files stay on the CDN", () => {
  assert.equal(playbackUrl(remote), "/api/music?id=dQw4w9WgXcQ");
  assert.equal(playbackUrl({ ...remote, id: "local", audioFileId: "file" }), "/api/cdn/files/file");
});
test("search preserves local ranking and deduplicates recordings", () => {
  const local = [1, 2, 3, 4].map((i) => ({ ...remote, id: String(i), title: "Local " + i }));
  const duplicate = { ...remote, title: " LOCAL 1 " };
  assert.deepEqual(
    mergeTracks(local, [duplicate, remote, remote]).map((s) => s.id),
    ["1", "2", "3", remote.id, "4"],
  );
  assert.deepEqual(mergeTracks([], [remote]), [remote]);
});
