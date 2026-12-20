// Read-only. Run with npm run bench:media while the web app is running.
import "dotenv/config";
import { db, schema } from "../src/db";
import { readStoredFile } from "../src/lib/storage";

const bytes = 128 * 1024;

async function measure(load: () => Promise<Response>, start: number) {
  const t = performance.now();
  const response = await load();
  const reader = response.body?.getReader();
  try {
    if (response.status !== 206 || !reader) throw Error(`HTTP ${response.status}`);
    const expected = `bytes ${start}-${start + bytes - 1}/`;
    if (!response.headers.get("content-range")?.startsWith(expected)) throw Error("Invalid range");
    let first: number | undefined;
    let received = 0;
    while (received < bytes) {
      const { done, value } = await reader.read();
      if (done) throw Error("Truncated range");
      first ??= performance.now() - t;
      received += value.length;
    }
    return { first: Math.round(first!), chunk: Math.round(performance.now() - t) };
  } finally {
    await reader?.cancel().catch(() => {});
  }
}

async function main() {
  const base = new URL(process.env.NEXT_PUBLIC_APP_URL!);
  const tracks = await db
    .select({ id: schema.songs.audioFileId })
    .from(schema.songs)
    .orderBy(schema.songs.id)
    .limit(10);
  if (!tracks.length) throw Error("No tracks");
  for (const start of [0, 1024 * 1024]) {
    for (const path of ["storage", "web"]) {
      const results = [];
      const errors: Record<string, number> = {};
      for (const { id } of tracks) {
        const range = `bytes=${start}-${start + bytes - 1}`;
        try {
          results.push(
            await measure(
              () =>
                path === "storage"
                  ? readStoredFile(id, range, AbortSignal.timeout(12000))
                  : fetch(new URL(`/api/cdn/files/${encodeURIComponent(id)}`, base), {
                      headers: { range },
                      signal: AbortSignal.timeout(12000),
                    }),
              start,
            ),
          );
        } catch (error) {
          const key =
            error instanceof Error && /^(HTTP \d+|Invalid range|Truncated range)$/.test(error.message)
              ? error.message
              : "Network error or timeout";
          errors[key] = (errors[key] ?? 0) + 1;
          process.exitCode = 1;
        }
      }
      const median = (values: number[]) => {
        values.sort((a, b) => a - b);
        const mid = Math.floor(values.length / 2);
        return values.length ? (values[mid] + values[(values.length - 1) >> 1]) / 2 : null;
      };
      console.log(path, start ? "seek" : "start", {
        samples: tracks.length,
        successful: results.length,
        errors,
        medianFirstByteMs: median(results.map((r) => r.first)),
        median128KiBMs: median(results.map((r) => r.chunk)),
      });
    }
  }
}

main()
  .catch(() => {
    console.error("Check database connection, song library and NEXT_PUBLIC_APP_URL.");
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
