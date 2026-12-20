// Manual database backup. Keep credentials out of process arguments and logs.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const connection = new URL(process.env.DB_BACKUP_URL || process.env.DB_URL);
const target = resolve(process.env.BACKUP_DIR || "data/backups");
process.umask(0o077);
const env = {
  PATH: process.env.PATH,
  PGHOST: connection.hostname,
  PGPORT: connection.port || "5432",
  PGUSER: decodeURIComponent(connection.username),
  PGPASSWORD: decodeURIComponent(connection.password),
  PGDATABASE: decodeURIComponent(connection.pathname.slice(1)),
  PGSSLMODE: "require",
  PGCONNECT_TIMEOUT: "10",
};
function run(binary, args) {
  const result = spawnSync(binary, args, { env, stdio: "ignore" });
  if (result.error?.code === "ENOENT")
    throw new Error("Install PostgreSQL client tools including " + binary);
  if (result.status !== 0)
    throw new Error(binary + " failed. Check permissions, connection and client version.");
}
run("pg_dump", ["--version"]);
run("pg_restore", ["--version"]);
mkdirSync(target, { recursive: true, mode: 0o700 });
const tmp = mkdtempSync(join(target, "groove-"));
const pending = join(tmp, "snapshot.dump");
try {
  run("pg_dump", ["--no-password", "--format=custom", "--file", pending]);
  run("pg_restore", ["--list", pending]);
  const name = "groove-" + new Date().toISOString().replaceAll(":", "-") + ".dump";
  renameSync(pending, join(target, name));
  console.log("Database archive created and table of contents checked", name);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
