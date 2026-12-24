import test from "node:test";
import assert from "node:assert/strict";
import { cached, invalidate } from "../src/lib/server-cache";

delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;

test("concurrent shelf readers share one load and user keys remain distinct", async () => {
  let reads = 0;
  const first = Array.from({ length: 100 }, () =>
    cached("userprofile:one", 1000, async () => ++reads),
  );
  const other = cached("userprofile:two", 1000, async () => 2);
  assert.deepEqual(await Promise.all(first), Array(100).fill(1));
  assert.equal(reads, 1);
  assert.equal(await other, 2);
});

test("a failed load can be retried immediately", async () => {
  await assert.rejects(cached("failure", 1000, async () => { throw Error("offline"); }));
  assert.equal(await cached("failure", 1000, async () => "back"), "back");
});

test("invalidating during refresh prevents a stale fill", async () => {
  let finish!: (value: string) => void;
  const wait = new Promise<string>((resolve) => { finish = resolve; });
  const old = cached("songs:test", 1000, () => wait);
  await invalidate("songs:");
  assert.equal(await cached("songs:test", 1000, async () => "fresh"), "fresh");
  finish("stale");
  await old;
  assert.equal(await cached("songs:test", 1000, async () => "miss"), "fresh");
});
