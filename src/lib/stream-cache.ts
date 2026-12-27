import { cacheAudioStart, prefixBytes as PREFIX, readIntro, removeIntro } from "./intro-cache";
import { readStoredFile } from "./storage";
import { setTimeout as schedule } from "node:timers";

// Per-process cache for immutable media. A short prefix can outlive the full
// recording, and every listener reads independently from the same fill.

const LIMIT = 128 * 1024 * 1024;
const MAX_OBJECT = 32 * 1024 * 1024;
type Entry = { data: Uint8Array; total: number; type: string };
const entries = new Map<string, Entry>();
let used = 0;
let reserved = 0;

function remember(key: string, entry: Entry) {
  const previous = entries.get(key);
  if (previous) used -= previous.data.length;
  entries.delete(key);
  entries.set(key, entry);
  used += entry.data.length;
  trim();
}

function trim() {
  while (used + reserved > LIMIT || entries.size > 512) {
    const oldest = entries.keys().next().value!;
    used -= entries.get(oldest)!.data.length;
    entries.delete(oldest);
  }
}

function response(entry: Entry, range: string | null, body: ReadableStream<Uint8Array>, source: string) {
  const { total, type } = entry;
  const [start, end] = bounds(range, total);
  const headers = new Headers({
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Content-Length": String(end - start + 1),
    "Cache-Control": "public, max-age=31536000, immutable",
    "X-Groove-Cache": source,
  });
  if (range) headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
  return new Response(body, { status: range ? 206 : 200, headers });
}

function bounds(range: string | null, total: number) {
  if (!range) return [0, total - 1];
  const [a, b] = range.slice(6).split("-");
  return a
    ? [Number(a), b ? Math.min(Number(b), total - 1) : total - 1]
    : [Math.max(0, total - Number(b)), total - 1];
}

type Fill = { entry: Entry; stream: () => ReadableStream<Uint8Array> };
const pending = new Map<string, Promise<Fill | Response>>();

// One producer writes sequentially. Subscribers wait for the next chunk,
// without teeing a second unbounded queue for a slow or disconnected user.
function fill(key: string, entry: Entry, offset: number, upstream: Promise<Response>): Fill {
  const { data, total } = entry;
  reserved += data.length;
  trim();
  let available = offset;
  let failure = false;
  const waiting = new Set<() => void>();
  const wake = () => {
    for (const fn of waiting) fn();
    waiting.clear();
  };
  // Only repair complete, immutable recordings. Never append a full response
  // or a range with a different offset to audio already handed to a listener.
  const repairable = !key.endsWith(":head") && data.length === total &&
    total >= 65536 && entry.type.startsWith("audio/");
  async function consume(body: ReadableStream<Uint8Array>, watch: boolean) {
    const reader = body.getReader();
    // Leave time for a replacement range before Android's 10s socket timeout.
    const watchdog = watch ? schedule(() => { void reader.cancel().catch(() => {}); }, 5500) : null;
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value.byteLength) continue;
        watchdog?.refresh();
        data.set(value, available);
        available += value.length;
        wake();
      }
      if (available !== data.length) throw Error("Incomplete media");
    } finally {
      if (watchdog) clearTimeout(watchdog);
      if (available < data.length) void reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  }
  async function pump() {
    try {
      const res = await upstream;
      if (
        !res.body ||
        (offset &&
          (res.status !== 206 ||
            res.headers.get("content-range") !== `bytes ${offset}-${total - 1}/${total}`))
      ) {
        await res.body?.cancel();
        throw Error("Unexpected stream range");
      }
      try {
        await consume(res.body, repairable);
      } catch (error) {
        if (!repairable || available === 0 || available >= total || error instanceof RangeError) throw error;
        // One retry per fill, shared by all listeners. The same memory reservation
        // and per-reader cursors stay in place during recovery.
        const tail = await readStoredFile(key, `bytes=${available}-`, AbortSignal.timeout(90000));
        const tag = res.headers.get("etag");
        const length = tail.headers.get("content-length");
        if (!tail.body || tail.status !== 206 ||
            tail.headers.get("content-range") !== `bytes ${available}-${total - 1}/${total}` ||
            (length !== null && Number(length) !== total - available) ||
            (tag && tag !== tail.headers.get("etag")) ||
            tail.headers.get("content-type")?.split(";")[0] !== entry.type.split(";")[0]) {
          await tail.body?.cancel();
          throw Error("Invalid audio continuation");
        }
        await consume(tail.body, true);
      }
    } catch {
      failure = true;
      if (offset) {
        void removeIntro(key);
        // A rejected continuation must not poison retries.
        const head = entries.get(key + ":head");
        if (head) {
          used -= head.data.length;
          entries.delete(key + ":head");
        }
      }
    } finally {
      reserved -= data.length;
      if (!failure) {
        remember(key, entry);
        if (!offset && data.length === total) void cacheAudioStart(key, entry.type, data);
        if (data.length > PREFIX) remember(key + ":head", { ...entry, data: data.slice(0, PREFIX) });
      }
      pending.delete(key);
      wake();
    }
  }
  void pump();
  return {
    entry,
    stream() {
      let cursor = 0;
      let cancelled = false;
      let resume: (() => void) | undefined;
      return new ReadableStream({
        async pull(controller) {
          if (cursor === available && !failure && cursor < data.length) {
            await new Promise<void>((resolve) => {
              resume = resolve;
              waiting.add(resolve);
            });
          }
          if (cancelled) return;
          if (failure) return controller.error(Error("Media unavailable"));
          const end = Math.min(available, cursor + 65536);
          if (end > cursor) controller.enqueue(data.slice(cursor, end));
          cursor = end;
          if (cursor === data.length) controller.close();
        },
        cancel() {
          cancelled = true;
          if (resume) {
            waiting.delete(resume);
            resume();
          }
        },
      });
    },
  };
}

export async function streamFile(id: string, range: string | null, signal: AbortSignal) {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return new Response(null, { status: 400 });
  if (range !== null && !/^bytes=(?:\d{1,12}-\d{0,12}|-\d{1,12})$/.test(range))
    return new Response(null, { status: 416 });

  const headKey = id + ":head";
  let hit = entries.get(id) ?? entries.get(headKey);
  if (!hit && !pending.has(id) && (!range || range.startsWith("bytes=0-"))) {
    const saved = await readIntro(id);
    hit = entries.get(id) ?? entries.get(headKey) ?? saved;
    if (saved && hit === saved) remember(headKey, saved);
  }
  if (hit) {
    const [start, end] = bounds(range, hit.total);
    if (start > end || start >= hit.total)
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${hit.total}` } });
    if (end < hit.data.length) {
      remember(entries.has(id) ? id : headKey, hit);
      // Bound per-listener copies even on a full-file cache hit.
      let cursor = start;
      return response(
        hit,
        range,
        new ReadableStream({
          pull(controller) {
            const next = Math.min(cursor + 65536, end + 1);
            controller.enqueue(hit.data.slice(cursor, next));
            cursor = next;
            if (cursor > end) controller.close();
          },
        }),
        "hit",
      );
    }
  }

  const prefix = range === `bytes=0-${PREFIX - 1}`;
  const direct = () => readStoredFile(id, range, signal);
  if (!prefix && range && range !== "bytes=0-") return direct();
  const key = prefix ? headKey : id;
  const existing = pending.get(key);
  if (!existing && pending.size >= 12) return direct();

  async function load() {
    const timeout = AbortSignal.timeout(90000);
    if (!prefix && hit && hit.total <= MAX_OBJECT && reserved + hit.total <= LIMIT) {
      const data = new Uint8Array(hit.total);
      data.set(hit.data);
      return fill(
        id,
        { ...hit, data },
        hit.data.length,
        readStoredFile(id, `bytes=${hit.data.length}-`, timeout),
      );
    }
    const res = await readStoredFile(id, range, timeout);
    // Dropin can omit Content-Length on chunked 206 responses.
    const span = /^bytes 0-(\d+)\/(\d+)$/.exec(res.headers.get("content-range") ?? "");
    const size = Number(res.headers.get("content-length") ?? (span ? Number(span[1]) + 1 : 0));
    const type = res.headers.get("content-type") || "";
    const total = res.status === 206 ? Number(res.headers.get("content-range")?.split("/")[1]) : size;
    if (
      (!range && res.status !== 200) ||
      !res.ok ||
      !res.body ||
      !Number.isSafeInteger(total) ||
      total <= 0 ||
      size !== (prefix ? Math.min(PREFIX, total) : total) ||
      size > MAX_OBJECT ||
      reserved + size > LIMIT ||
      !/^(audio|image)\//.test(type) ||
      (range &&
        (res.status !== 206 || res.headers.get("content-range") !== `bytes 0-${size - 1}/${total}`))
    )
      return res;
    return fill(key, { data: new Uint8Array(size), total, type }, 0, Promise.resolve(res));
  }

  const task = existing ?? load();
  if (!existing) pending.set(key, task);
  try {
    const result = await task;
    if (result instanceof Response) {
      pending.delete(key);
      return existing ? direct() : result;
    }
    return response(result.entry, range, result.stream(), existing ? "shared" : hit ? "prefix" : "miss");
  } catch (error) {
    pending.delete(key);
    throw error;
  }
}
