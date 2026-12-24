// Generate a fresh schema with node_modules/.bin/drizzle-kit generate --dialect postgresql --schema ./src/db/schema.ts --out /tmp/groove-bench-schema
// Run with node --require tsx/cjs scripts/home-benchmark.cjs <generated-schema.sql>
// Requires a fresh local TLS-enabled Postgres database named groove_benchmark.
// Supply local credentials via PGUSER, PGPASSWORD and PGPORT. Never reads .env.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { NextRequest } = require("next/server");

const url = new URL("postgres://127.0.0.1/groove_benchmark");
url.port = process.env.PGPORT ?? "5432";
url.username = process.env.PGUSER ?? "postgres";
url.password = process.env.PGPASSWORD ?? "";
process.env.DB_URL = url.href;
process.env.BETTER_AUTH_SECRET = randomUUID();
process.env.BETTER_AUTH_URL = "http://localhost:3000";
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.UPSTASH_REDIS_REST_TOKEN;
const sql = require("../src/db/index.ts").db.$client;
const { GET } = require("../src/app/api/home/route.ts");

async function main() {
  const [state] = await sql`select current_database() as name,
    (select count(*) from pg_tables where schemaname = 'public')::int as tables`;
  assert.equal(state.name, "groove_benchmark");
  assert.equal(state.tables, 0, "Use an empty benchmark database");
  const schema = fs.readFileSync(process.argv[2], "utf8");
  await sql.unsafe(schema);
  await sql.unsafe(fs.readFileSync("scripts/web-features.sql", "utf8"));
  await sql.unsafe(`
insert into "user"(id,name,email,country) select 'u'||i,'Singer '||i,'u'||i||'@example.invalid','IN' from generate_series(1,100)i;
insert into session(id,user_id,token,expires_at) select id,id,'bench-'||id,now()+interval '1 day' from "user";
insert into artists(id,name,country) select md5('a'||i)::uuid,'artist '||i,'IN' from generate_series(0,49)i;
insert into songs(id,title,audio_file_id,primary_artist_id,plays,duration_sec,genre) select md5('s'||i)::uuid,'track '||i,'file'||i,md5('a'||(i%50))::uuid,1000-i,210,'Pop' from generate_series(1,1000)i;
insert into song_artists(song_id,artist_id) select md5('s'||i)::uuid,md5('a'||((i+1)%50))::uuid from generate_series(1,1000)i;
insert into likes(user_id,song_id) select 'u'||i,md5('s'||i)::uuid from generate_series(1,100)i;
insert into plays(user_id,song_id,played_at) select 'u'||i,md5('s'||(i+j))::uuid,now()-j*interval '1 minute' from generate_series(1,100)i,generate_series(0,99)j;
`);
  await sql`analyze`;
  for (const round of ["cold", "warm"]) {
    const times = await Promise.all(Array.from({ length: 100 }, async (_, index) => {
      const id = index + 1;
      const start = performance.now();
      const response = await GET(new NextRequest("http://localhost:3000/api/home", {
        headers: { authorization: "Bearer bench-u" + id },
      }));
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.recentPlays[0].title, "track " + id);
      assert.equal(data.recentPlays[0].liked, true);
      assert.equal(data.recentPlays[1].liked, false);
      assert.equal(data.trending.length, 10);
      assert.equal(data.trending[0].artists.length, 2);
      return performance.now() - start;
    }));
    times.sort((a, b) => a - b);
    console.log({ round, requests: times.length, p50ms: Math.round(times[49]), p95ms: Math.round(times[94]) });
  }
  const { searchAll } = require("../src/lib/queries.ts");
  const result = await searchAll("artist 23", "u1");
  assert.ok(result.artists.some(a => a.name === "artist 23" && !a.isFollowing));
  assert.ok(result.songs.some(s => s.title === "track 23"));
  assert.ok(result.songs.some(s => s.title === "track 22"));
  assert.equal((await GET(new NextRequest("http://localhost:3000/api/home"))).status, 401);
}
main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => sql.end());
