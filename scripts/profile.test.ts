import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { profilePhoto, photoLimit } from "../src/lib/profile-photo";

test("profile upload crops, converts and strips identifying metadata", async () => {
  const input = await sharp({
    create: { width: 700, height: 520, channels: 3, background: "blue" },
  })
    .withExif({ IFD0: { Artist: "Private" } })
    .jpeg()
    .toBuffer();
  const output = await profilePhoto(
    new File([new Uint8Array(input)], "test.jpg"),
  );
  const meta = await sharp(await output.arrayBuffer()).metadata();
  assert.deepEqual(
    [meta.format, meta.width, meta.height, meta.exif],
    ["webp", 512, 512, undefined],
  );
});

test("profile upload rejects disguised markup, invalid and oversized photos", async () => {
  for (const data of [
    "<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/>",
    "bad",
    new Uint8Array(photoLimit + 1),
  ])
    await assert.rejects(
      profilePhoto(new File([data], "test.png", { type: "image/png" })),
    );
});
