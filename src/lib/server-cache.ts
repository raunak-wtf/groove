/**
 * Two-tier TTL cache for hot, explicitly keyed API data.
 *
 *   L1 — in-process Map, ~3s. Absorbs request bursts with zero latency.
 *   L2 — Upstash Redis, full TTL. Shared across ALL server instances and
 *        survives restarts, so a warm cache is a cluster-wide warm cache.
 *
 * Every existing call site (sessions, song lists, taste profiles, feed
 * version) gets the Redis tier for free — same `cached(key, ttl, make)` API.
 *
 * Invalidation clears L1 synchronously and deletes the matching keys in
 * Redis, so on multi-instance deployments stale data ages out within the
 * 3s L1 window. If Redis is unavailable everything degrades to pure
 * in-memory caching — the app never breaks.
 */
import { redisClient, rkey } from "@/lib/redis";

const store = new Map<string, { value: unknown; expires: number }>();

/** L1 is deliberately short so cross-instance invalidation lands quickly. */
const L1_TTL_MS = 3_000;

const DATE_KEY_RE = /At$/; // createdAt, updatedAt, expiresAt, computedAt …
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * JSON round-trips Date objects into ISO strings. Values cached in memory
 * keep real Dates, so restore parity for Redis reads — otherwise date
 * comparisons on sessions/profiles would silently misbehave.
 */
function reviveDates(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reviveDates);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] =
        typeof v === "string" && DATE_KEY_RE.test(k) && ISO_DATE_RE.test(v)
          ? new Date(v)
          : reviveDates(v);
    }
    return out;
  }
  return value;
}

export async function cached<T>(key: string, ttlMs: number, make: () => Promise<T>): Promise<T> {
  // ── L1: in-process ──
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;

  if (hit) store.delete(key);
  const existing = pending.get(key);
  if (existing) return existing as Promise<T>;

  // Install the promise before starting I/O. An invalidation detaches old
  // readers so a delayed result cannot refill the cache after a mutation.
  const task: Promise<T> = Promise.resolve().then(async () => {
    const r = redisClient();
    const remember = (value: T) => {
      if (pending.get(key) !== task) return;
      if (store.size >= 512) store.delete(store.keys().next().value!);
      const localTtl = !r && key.startsWith("songs:") ? 30_000 : L1_TTL_MS;
      store.set(key, { value, expires: Date.now() + Math.min(ttlMs, localTtl) });
    };
    if (r) {
      try {
        const raw = await r.get(rkey(key));
        if (raw !== null) {
          const value = reviveDates(typeof raw === "string" ? JSON.parse(raw) : raw) as T;
          remember(value);
          return value;
        }
      } catch { /* fall back to the origin */ }
    }
    const value = await make();
    remember(value);
    if (r && pending.get(key) === task) {
      try {
        await r.set(rkey(key), JSON.stringify(value), { px: ttlMs });
      } catch { /* best effort */ }
    }
    return value;
  }).finally(() => {
    if (pending.get(key) === task) pending.delete(key);
  });
  pending.set(key, task);
  return task;
}

const pending = new Map<string, Promise<unknown>>();

/** Drop every cache entry (both tiers) whose key starts with `prefix`. */
export async function invalidate(prefix: string): Promise<void> {
  for (const key of pending.keys()) if (key.startsWith(prefix)) pending.delete(key);
  for (const k of store.keys()) {
    if (k.startsWith(prefix)) store.delete(k);
  }
  const r = redisClient();
  if (!r) return;
  try {
    const keys = await r.keys(rkey(prefix) + "*");
    if (keys.length > 0) await r.del(...keys);
  } catch {
    /* other instances age entries out via TTL */
  }
}

/** Clear everything (tests / admin full refresh). */
export async function invalidateAll(): Promise<void> {
  pending.clear();
  store.clear();
  const r = redisClient();
  if (!r) return;
  for (const prefix of ["songs:", "public-songs:", "artists:", "userprofile:"]) {
    try {
      const keys = await r.keys(rkey(prefix) + "*");
      if (keys.length > 0) await r.del(...keys);
    } catch {
      /* best-effort */
    }
  }
}
