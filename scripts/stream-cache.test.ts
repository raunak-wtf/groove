import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const original = process.cwd();
let scratch: string;
let streamFile: typeof import("../src/lib/stream-cache").streamFile;
before(async () => {
  scratch = await mkdtemp(join(tmpdir(), "groove-stream-"));
  process.chdir(scratch);
  ({ streamFile } = await import("../src/lib/stream-cache"));
});
after(async () => {
  process.chdir(original);
  if (scratch) await rm(scratch, { recursive: true, force: true });
});

const read = (id: string, range: string | null) => streamFile(id, range, new AbortController().signal);

test("a chunked intro and a shared continuation reproduce the source, including seeks", async (t) => {
  const bytes = Buffer.alloc(850000);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  const ranges: string[] = [];
  t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    const range = new Headers(init.headers).get("range")!;
    ranges.push(range);
    const [a, b] = range.slice(6).split("-");
    const start = Number(a);
    const end = b ? Number(b) : bytes.length - 1;
    return new Response(bytes.subarray(start, end + 1), {
      status: 206,
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Range": `bytes ${start}-${end}/${bytes.length}`,
      },
    });
  });
  const id = crypto.randomUUID();
  const head = await read(id, "bytes=0-524287");
  assert.deepEqual(Buffer.from(await head.arrayBuffer()), bytes.subarray(0, 524288));
  const streams = await Promise.all([read(id, "bytes=0-"), read(id, null), read(id, "bytes=0-")]);
  assert.deepEqual(
    streams.map((r) => r.status),
    [206, 200, 206],
  );
  await streams[0].body!.cancel();
  for (const r of streams.slice(1)) assert.deepEqual(Buffer.from(await r.arrayBuffer()), bytes);
  const seek = await read(id, "bytes=524280-524300");
  assert.deepEqual(Buffer.from(await seek.arrayBuffer()), bytes.subarray(524280, 524301));
  assert.deepEqual(Buffer.from(await (await read(id, "bytes=-47")).arrayBuffer()), bytes.subarray(-47));
  assert.equal((await read(id, "bytes=900000-")).status, 416);
  assert.equal((await read(id, "bytes=9-3")).status, 416);
  assert.deepEqual(ranges, ["bytes=0-524287", "bytes=524288-"]);
});

test("truncated streams are discarded and can be retried", async (t) => {
  const id = crypto.randomUUID();
  let count = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(++count === 1 ? "abc" : "abcd", {
        status: 206,
        headers: { "Content-Type": "audio/mpeg", "Content-Range": "bytes 0-3/4" },
      }),
  );
  await assert.rejects((await read(id, "bytes=0-")).arrayBuffer());
  assert.equal(await (await read(id, "bytes=0-")).text(), "abcd");
  assert.equal(count, 2);
});

test("malformed identifiers and ranges never reach storage", async (t) => {
  const remote = t.mock.method(globalThis, "fetch");
  assert.equal((await read("../test", null)).status, 400);
  assert.equal((await read("test", "bytes=0-2,8-9")).status, 416);
  assert.equal(remote.mock.callCount(), 0);
});

test("a server restart can serve the first bytes before storage resumes", async (t) => {
  const { saveIntro, prefixBytes, removeIntro, readIntro } = await import("../src/lib/intro-cache");
  const id = crypto.randomUUID();
  const { mkdir } = await import("node:fs/promises");
  await mkdir("data/intros-v1", { recursive: true });
  t.after(() => removeIntro(id));
  const total = prefixBytes + 4;
  const intro = new Response(Buffer.alloc(prefixBytes, 65), {
    status: 206,
    headers: {
      "content-range": "bytes 0-" + (prefixBytes - 1) + "/" + total,
      "content-type": "audio/mpeg",
    },
  });
  assert.equal(await saveIntro(id, intro), true);
  assert.equal((await readIntro(id))?.total, total);
  let resume!: (r: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    resume = resolve;
  });
  const remote = t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get("range"), "bytes=" + prefixBytes + "-");
    return pending;
  });
  const playback = await read(id, "bytes=0-");
  assert.equal(playback.headers.get("X-Groove-Cache"), "prefix");
  const reader = playback.body!.getReader();
  const first = await reader.read();
  assert.equal(first.value?.[0], 65);
  resume(
    new Response("rest", {
      status: 206,
      headers: { "content-range": "bytes " + prefixBytes + "-" + (total - 1) + "/" + total },
    }),
  );
  let size = first.value!.length;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
  }
  assert.equal(size, total);
  assert.equal(remote.mock.callCount(), 1);
});

test("native resume survives a proxy stripping Range and refuses a full-file restart", async (t) => {
  const { mediaResponse } = await import("../src/lib/media-response");
  const readAt = (offset: string) =>
    mediaResponse(crypto.randomUUID(), null, offset, new AbortController().signal, false);
  const source = t.mock.method(globalThis, "fetch", async (_: string, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get("range"), "bytes=23543901-");
    return new Response("tail", {
      status: 206,
      headers: { "Content-Range": "bytes 23543901-23543904/23543905", "Content-Type": "audio/mpeg" },
    });
  });
  const tail = await readAt("23543901");
  assert.equal(tail.status, 200);
  assert.equal(tail.headers.get("x-groove-range"), "bytes 23543901-23543904/23543905");
  assert.equal(tail.headers.get("cloudflare-cdn-cache-control"), "no-store");
  assert.equal(await tail.text(), "tail");
  source.mock.mockImplementation(async () => new Response("full recording"));
  assert.equal(await (await readAt("0")).text(), "full recording");
  assert.equal((await readAt("23543901")).status, 502);
  assert.equal((await readAt("-1")).status, 416);
  assert.equal(source.mock.callCount(), 3);
});

test("completed audio persists a restart prefix without extra storage requests", async (t) => {
  const { prefixBytes, removeIntro, readIntro, cacheAudioStart } = await import("../src/lib/intro-cache");
  const id = crypto.randomUUID();
  t.after(() => removeIntro(id));
  const bytes = Buffer.alloc(prefixBytes + 256, 42);
  const upstream = t.mock.method(globalThis, "fetch", async () => new Response(bytes, {
    headers: { "content-type": "audio/mpeg", "content-length": String(bytes.length) }
  }));
  assert.deepEqual(Buffer.from(await (await read(id, null)).arrayBuffer()), bytes);
  let intro = await readIntro(id);
  for (let attempt = 0; !intro && attempt < 100; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 10));
    intro = await readIntro(id);
  }
  assert.equal(intro?.total, bytes.length);
  assert.deepEqual(Buffer.from(intro!.data), bytes.subarray(0, prefixBytes));
  assert.equal(upstream.mock.callCount(), 1);
  assert.equal(cacheAudioStart(id, "image/jpeg", bytes), undefined);
  assert.equal(cacheAudioStart("../invalid", "audio/mpeg", bytes), undefined);
});

test("a stalled audio origin recovers once for all listeners at the exact next byte", { timeout: 12000 }, async (t) => {
  const id = crypto.randomUUID();
  const data = Buffer.alloc(252000);
  for (let i = 0; i < data.length; i++) data[i] = i % 197;
  let stopped = false;
  const ranges: string[] = [];
  const split = 98271;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const range = new Headers(init.headers).get("range")!;
    ranges.push(range);
    const start = range === "bytes=0-" ? 0 : split;
    const body = start ? data.subarray(start) : new ReadableStream({
      start(controller) { controller.enqueue(data.subarray(0, split)); },
      cancel() { stopped = true; },
    });
    return new Response(body, {
      status: 206,
      headers: { "content-type": "audio/mpeg", "content-range": `bytes ${start}-${data.length - 1}/${data.length}` },
    });
  });
  const first = await read(id, "bytes=0-");
  const second = await read(id, "bytes=0-");
  const cancelled = await read(id, null);
  await cancelled.body!.cancel();
  assert.equal(second.headers.get("x-groove-cache"), "shared");
  for (const listener of [first, second]) assert.deepEqual(Buffer.from(await listener.arrayBuffer()), data);
  assert.equal(stopped, true);
  assert.deepEqual(ranges, ["bytes=0-", "bytes=98271-"]);
  assert.equal((await read(id, "bytes=0-10")).headers.get("x-groove-cache"), "hit");
});

test("a broken or changed continuation is never replayed or cached", async (t) => {
  const data = Buffer.alloc(98000, 7);
  for (const problem of ["full", "offset", "changed", "short"]) {
    const id = crypto.randomUUID();
    let calls = 0;
    const stub = t.mock.method(globalThis, "fetch", async () => {
      calls++;
      const headers = { "content-type": "audio/mpeg", "etag": '"v1"', "content-range": "bytes 0-97999/98000" };
      if (calls === 1) return new Response(data.subarray(0, 34567), { status: 206, headers });
      if (problem === "full") return new Response(data, { status: 200, headers });
      headers["content-range"] = problem === "offset" ? "bytes 34566-97999/98000" : "bytes 34567-97999/98000";
      if (problem === "changed") headers.etag = '"v2"';
      return new Response(data.subarray(34567, problem === "short" ? 35000 : data.length), { status: 206, headers });
    });
    await assert.rejects((await read(id, "bytes=0-")).arrayBuffer());
    assert.equal(calls, 2);
    stub.mock.mockImplementation(async () => new Response(data, {
      headers: { "content-type": "audio/mpeg", "content-length": String(data.length) },
    }));
    const fresh = await read(id, null);
    assert.equal(fresh.headers.get("x-groove-cache"), "miss");
    assert.deepEqual(Buffer.from(await fresh.arrayBuffer()), data);
    stub.mock.restore();
  }
});
