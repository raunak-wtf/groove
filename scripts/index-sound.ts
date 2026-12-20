import "dotenv/config";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import ffmpeg from "ffmpeg-static";
import { db, schema } from "../src/db";
import { readStoredFile } from "../src/lib/storage";

// Aggregate short-time energy and high-frequency change. The last six
// dimensions describe pulse strength across a bank of rhythmic lags.
function describe(pcm: Buffer) {
  const energy: number[] = [];
  let delta = 0,
    power = 0;
  for (let i = 0; i + 320 <= pcm.length; i += 320) {
    let sum = 0,
      last = 0;
    for (let j = i; j < i + 320; j += 2) {
      const v = pcm.readInt16LE(j) / 32768;
      sum += v * v;
      if (j > i) delta += (v - last) ** 2;
      last = v;
    }
    energy.push(Math.sqrt(sum / 160));
    power += sum;
  }
  if (energy.length < 150 || power < 0.001) throw Error("Short sample");
  const mean = energy.reduce((a, b) => a + b, 0) / energy.length;
  const onset = energy.map((v, i) => Math.max(0, v - (energy[i - 1] ?? v)));
  const norm = onset.reduce((a, b) => a + b * b, 0) || 1;
  const pulse = [18, 22, 26, 30, 34, 38].map((lag) =>
    Math.max(
      ...[-1, 0, 1, 2].map(
        (d) => onset.reduce((s, v, i) => s + v * (onset[i - lag - d] ?? 0), 0) / norm,
      ),
    ),
  );
  return [
    Math.log(mean),
    Math.log(delta / power + 0.0001),
    Math.sqrt(power / 160 / energy.length) / mean,
    ...pulse,
  ];
}
async function main() {
  if (!ffmpeg) throw Error("FFmpeg missing");
  mkdirSync("data", { recursive: true });
  const path = "data/sound-v1.json";
  let index: Record<string, number[]> = {};
  try {
    index = JSON.parse(readFileSync(path, "utf8"));
  } catch {}
  const tracks = await db.select({ id: schema.songs.audioFileId }).from(schema.songs);
  const todo = tracks.filter((t) => !index[t.id]);
  let failed = 0;
  async function worker() {
    for (let track = todo.pop(); track; track = todo.pop()) {
      try {
        const r = await readStoredFile(track.id, "bytes=0-786431", AbortSignal.timeout(18000));
        if (r.status !== 206) {
          await r.body?.cancel();
          throw Error();
        }
        const result = spawnSync(
          ffmpeg!,
          [
            "-v",
            "error",
            "-protocol_whitelist",
            "pipe",
            "-i",
            "pipe:0",
            "-t",
            "20",
            "-vn",
            "-ac",
            "1",
            "-ar",
            "8000",
            "-f",
            "s16le",
            "pipe:1",
          ],
          { input: Buffer.from(await r.arrayBuffer()), timeout: 6000 },
        );
        index[track.id] = describe(result.stdout);
        writeFileSync(path + ".tmp", JSON.stringify(index), { mode: 0o600 });
        renameSync(path + ".tmp", path);
      } catch {
        failed++;
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  console.log({ total: tracks.length, indexed: tracks.length - failed, failed });
}
main().finally(() => db.$client.end());
