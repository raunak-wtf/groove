import "dotenv/config";
import { readFileSync } from "node:fs";
import { db } from "../src/db";

async function migrate() {
  const ddl = readFileSync("scripts/taste-maker.sql", "utf8");
  await db.$client.begin(async (tx) => {
    await tx`set local lock_timeout = '3s'`;
    await tx.unsafe(ddl).simple();
  });
  console.log("Taste Maker tables and views ready");
}

migrate()
  .catch((error) => {
    console.error("Migration rolled back", error.code, error.table);
    process.exitCode = 1;
  })
  .finally(() => db.$client.end());
