import "dotenv/config";
import { readFileSync } from "node:fs";
import { db } from "../src/db";
async function migrate() {
  const ddl = readFileSync("scripts/youtube-plays.sql", "utf8");
  await db.$client.begin(async (tx) => {
    await tx`set local lock_timeout = '3s'`;
    await tx.unsafe(ddl).simple();
  });
  console.log("YouTube play tracking ready");
}
migrate()
  .catch((e) => {
    console.error("Migration rolled back", e.code, e.table);
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
