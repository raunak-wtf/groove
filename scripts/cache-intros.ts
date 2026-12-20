import "dotenv/config";
import { desc } from "drizzle-orm";
import { db, schema } from "../src/db";
import { readStoredFile } from "../src/lib/storage";
import { readIntro, saveIntro, pruneIntros, prefixBytes } from "../src/lib/intro-cache";

async function main() {
  const songs = await db
    .select({ id: schema.songs.audioFileId })
    .from(schema.songs)
    .orderBy(desc(schema.songs.plays), desc(schema.songs.createdAt))
    .limit(256);
  const keep = new Set(songs.map((t) => t.id).filter((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id)));
  await pruneIntros(keep);
  const todo = [...keep];
  let ready = 0;
  async function worker() {
    for (let id = todo.pop(); id; id = todo.pop()) {
      try {
        if (
          (await readIntro(id)) ||
          (await saveIntro(
            id,
            await readStoredFile(id, "bytes=0-" + (prefixBytes - 1), AbortSignal.timeout(20000)),
          ))
        )
          ready++;
      } catch {
        /* An unavailable intro falls back to the original stream. */
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log(ready + " of " + keep.size + " intros available. Other files use regular streaming.");
}
main()
  .catch(() => {
    console.error("Intro cache refresh failed");
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
