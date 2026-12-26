import "dotenv/config";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { db } from "../src/db";
import { playStats } from "../src/lib/play-stats";

// Create isolated fixture tables and roll the whole test back, even on success.
async function check() {
  const rollback = new Error("fixture complete");
  const namespace = "test_" + randomUUID().replaceAll("-", "");
  const ddl = readFileSync("scripts/youtube-plays.sql", "utf8").replaceAll("public.", namespace + ".");
  try {
    await db.$client.begin(async tx => {
      await tx.unsafe(`create schema ${namespace}; set local search_path to ${namespace};
        create table plays(played_at timestamptz);
        create table mobile_tracks(user_id text,video_id text,played_at timestamptz,title text,artist text,
          primary key(user_id,video_id));
        insert into plays values(now());
        insert into mobile_tracks values ('a','x',now()-interval '40 days','X','Artist');`).simple();
      await tx.unsafe(ddl).simple();
      await tx.unsafe(ddl).simple();
      await tx`insert into mobile_tracks values ('b','x',null,'X','Artist'), ('b','y',now(),'Y','Artist')`;
      await tx`update mobile_tracks set played_at=coalesce(null, played_at), title='Edited'`;
      await tx`update mobile_tracks set played_at=now() where video_id='x'`;
      await tx`update mobile_tracks set played_at=now()-interval '1 second' where user_id='a'`;
      const stats = await playStats(tx);
      assert.equal(stats.total, 6);
      assert.equal(stats.youtube.total, 5);
      assert.equal(stats.topYoutube[0].plays, 4);
      assert.equal(stats.topYoutube[0].artistName, "Artist");
      assert.equal(stats.catalog.today, 1);
      assert.equal(stats.youtube.today, 3 + Number((await tx`select (now() at time zone 'Asia/Kolkata')::time >= time '00:00:01' as applies`)[0].applies));
      await tx`delete from mobile_tracks`;
      assert.equal((await playStats(tx)).total, 1);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
    console.log("Backfill, migration replay, metadata edits, repeat plays, ranking, periods and cascade passed");
  }
}
check().finally(() => db.$client.end());
