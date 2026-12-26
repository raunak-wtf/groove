import "dotenv/config";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { db } from "../src/db";
import { normalizeChatUsername } from "../src/lib/chat";

async function check() {
  const schema = "test_handles_" + crypto.randomUUID().replaceAll("-", "");
  const ddl = readFileSync("scripts/chat-handles.sql", "utf8").replaceAll("public.", schema + ".");
  const rollback = new Error("rollback");
  try {
    await db.$client.begin(async tx => {
      await tx.unsafe(`create schema ${schema};
        set local search_path = ${schema}, pg_catalog;
        create table "user"(id text primary key, name text);
        create table chat_profiles(user_id text primary key, username text unique, display_name text);
        insert into "user" values('1','Tannu'),('2','Sam');
        insert into chat_profiles values('1','tanu','Tannu');`).simple();
      await tx.unsafe(ddl).simple();
      await tx`insert into "user" values ('3','Sam'),('4','ADMIN'),('5','x@example.com'),('6','नमस्ते'),('7','12 _____ abc'),('8','J')`;
      const before = await tx`select * from chat_profiles order by user_id`;
      assert.equal(before.length,8);
      assert.equal(before[0].username,"tanu");
      assert.equal(before[4].display_name,"Listener");
      assert.match(before[4].username,/^listener_/);
      assert.match(before[3].username,/^listener_/);
      assert.equal(new Set(before.map(r=>r.username)).size,8);
      for (const row of before) assert.equal(normalizeChatUsername(row.username),row.username);
      await tx.unsafe(ddl).simple();
      const after = await tx`select * from chat_profiles order by user_id`;
      assert.deepEqual([...after],[...before]);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
    console.log("Backfill, signup, collisions, privacy and rerun checks passed");
  }
}
check().catch(e=>{ console.error(e.code,e.message);process.exitCode=1 }).finally(()=>db.$client.end());
