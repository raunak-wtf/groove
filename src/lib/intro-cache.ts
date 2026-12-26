import { readFile, mkdir, writeFile, rename, unlink, readdir } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export const prefixBytes = 512 * 1024;
const dir = path.join(process.cwd(), "data", "intros-v1");
const safe = /^[a-zA-Z0-9_-]{1,128}$/;
const file = (id: string) => path.join(dir, id + ".intro");
const headerBytes = 256;
export async function readIntro(id: string) {
  if (!safe.test(id)) return;
  try {
    const raw = await readFile(file(id));
    const { type, total } = JSON.parse(raw.toString("utf8", 0, headerBytes).trim());
    if (
      !Number.isSafeInteger(total) ||
      total <= prefixBytes ||
      total > 32 * 1024 * 1024 ||
      !/^audio\/[a-z0-9.+_-]+$/i.test(type) ||
      raw.length !== prefixBytes + headerBytes
    )
      return;
    return {
      type: String(type),
      total: Number(total),
      data: new Uint8Array(raw.buffer, raw.byteOffset + headerBytes, prefixBytes),
    };
  } catch {
    return;
  }
}
export async function removeIntro(id: string) {
  if (safe.test(id)) await unlink(file(id)).catch(() => {});
}
export async function pruneIntros(keep: Set<string>) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  for (const entry of await readdir(dir)) {
    if (entry.endsWith(".intro") && !keep.has(entry.slice(0, -6))) await removeIntro(entry.slice(0, -6));
  }
}
export async function saveIntro(id: string, r: Response) {
  const type = r.headers.get("content-type")?.split(";")[0].trim() ?? "";
  const total = Number(r.headers.get("content-range")?.split("/")[1]);
  if (
    !safe.test(id) ||
    r.status !== 206 ||
    !/^audio\/[a-z0-9.+_-]{1,80}$/i.test(type) ||
    !Number.isSafeInteger(total) ||
    total <= prefixBytes ||
    total > 32 * 1024 * 1024 ||
    r.headers.get("content-range") !== "bytes 0-" + (prefixBytes - 1) + "/" + total
  ) {
    await r.body?.cancel();
    return false;
  }
  const data = new Uint8Array(await r.arrayBuffer());
  if (data.length !== prefixBytes) return false;
  return writeIntro(id, type, total, data);
}

async function writeIntro(id: string, type: string, total: number, data: Uint8Array) {
  const temp = file(id) + "." + randomUUID() + ".tmp";
  try {
    await writeFile(
      temp,
      Buffer.concat([Buffer.from(JSON.stringify({ type, total }).padEnd(headerBytes)), data]),
      { mode: 0o600 },
    );
    await rename(temp, file(id));
    return true;
  } finally {
    await unlink(temp).catch(() => {});
  }
}

// Save only complete, validated audio starts. Disk IO never blocks a listener.
// Serialize eviction and bound queued copies even when storage is slow.
let writes = Promise.resolve();
let pendingWrites = 0;
let known: Set<string> | undefined;
export function cacheAudioStart(id: string, contentType: string, data: Uint8Array) {
  const type = contentType.split(";")[0].trim();
  const total = data.length;
  if (pendingWrites >= 4 || !safe.test(id) || !/^audio\/[a-z0-9.+_-]{1,80}$/i.test(type)
      || total <= prefixBytes || total > 32 * 1024 * 1024) return;
  const start = data.slice(0, prefixBytes);
  pendingWrites++;
  writes = writes.then(async () => {
    if (!known) {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      known = new Set((await readdir(dir)).filter(name => name.endsWith(".intro"))
        .map(name => name.slice(0, -6)).filter(name => safe.test(name)));
    }
    known.delete(id);
    while (known.size >= 256) {
      const oldest = known.values().next().value!;
      try {
        await unlink(file(oldest));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      known.delete(oldest);
    }
    await writeIntro(id, type, total, start);
    known.add(id);
  }).catch(() => { known = undefined; }).finally(() => { pendingWrites--; });
  return writes;
}
