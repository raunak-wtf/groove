import sharp from "sharp";

export const photoLimit = 8 * 1024 * 1024;

export async function profilePhoto(file: File) {
  if (!file.size || file.size > photoLimit) throw Error("Invalid photo size");
  const image = sharp(await file.arrayBuffer(), {
    limitInputPixels: 32_000_000,
    failOn: "error",
  });
  const meta = await image.metadata();
  if (!["jpeg", "png", "webp"].includes(meta.format) || (meta.pages ?? 1) > 1)
    throw Error("Unsupported photo");
  // Rotate before cropping. Re-encoding also discards GPS and other metadata.
  const bytes = await image
    .autoOrient()
    .resize(512, 512, { fit: "cover" })
    .webp({ quality: 85 })
    .toBuffer();
  return new File([new Uint8Array(bytes)], "avatar.webp", {
    type: "image/webp",
  });
}
