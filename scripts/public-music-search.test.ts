import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePublicMusic } from "../src/lib/public-music-search";

test("public search normalizes durations, filters invalid IDs and deduplicates", () => {
  const video = {
    videoId: "qf2V3mNzTjw",
    title: { runs: [{ text: "Test" }] },
    ownerText: { simpleText: "Artist" },
    lengthText: { simpleText: "1:03:05" },
  };
  const contents = [
    { videoRenderer: video },
    { compactVideoRenderer: video },
    { videoRenderer: { ...video, videoId: "bad" } },
  ];
  const data = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [{ itemSectionRenderer: { contents } }],
          },
        },
      },
    },
  };
  assert.deepEqual(
    parsePublicMusic(
      "<script>var ytInitialData = " + JSON.stringify(data) + ";</script>",
    ),
    [{ id: video.videoId, title: "Test", artist: "Artist", duration: 3785 }],
  );
});
test("unavailable pages and executable content are rejected", () => {
  assert.throws(() => parsePublicMusic("<html>Unavailable</html>"));
  assert.throws(() =>
    parsePublicMusic("<script>var ytInitialData = alert(1);</script>"),
  );
});
