import { db } from "@/db";
import { cached } from "./server-cache";
import { bucket, uuid } from "./taste-events";
import type { TasteData } from "./taste-rank";
import { listSongsByIds, listSongsShared } from "./queries";
import type { TasteProfile } from "./taste";
const sql = db.$client;
export async function tasteData(
  uid: string,
  params: URLSearchParams,
  seed?: string,
): Promise<TasteData> {
  const sid = params.get("session") || "",
    session = uuid.test(sid) ? sid : null;
  const hour = Number(params.get("hour") ?? 12);
  // Keep the per-listener reads in one round trip, and cache only aggregate trends.
  const [rows, trends] = await Promise.all([
    sql<Omit<TasteData, "trends">[]>`select
coalesce((select json_agg(r) from (with history as (
 select song_id,count(*)::int plays,sum(exp(-.05*greatest(0,extract(epoch from (now()-played_at))/86400)))::float8 decay,
 extract(epoch from now()-max(played_at))::float8/86400 age from plays where user_id=${uid} group by song_id
), skips as (select song_id,count(*)::int n from taste_events where user_id=${uid} and session_id=${session} and skipped group by song_id)
select s.id,s.primary_artist_id artist,s.genre,s.duration_sec duration,coalesce(h.plays,0) plays,coalesce(h.decay,0) decay,coalesce(h.age,9999) age,
coalesce(t.avg_completion,0)::float8 completion,coalesce(t.loop_count,0)::int loops,coalesce(t.is_session_starter,false) starter,
coalesce(t.skip_count,0)::int skips,extract(epoch from now()-t.last_skip)::float8/86400 skip_age,coalesce(k.n,0) session_skips
from history h full join (select * from user_song_stats where user_id=${uid}) t on h.song_id::text=t.song_id
join songs s on s.id::text=coalesce(t.song_id,h.song_id::text) left join skips k on k.song_id=s.id::text) r),'[]') stats,
coalesce((select json_agg(r) from (select query,clicked_song_id song,clicked_artist_id artist,extract(epoch from now()-created_at)::float8/86400 age from user_searches where user_id=${uid} and created_at>now()-interval '30 days' order by created_at desc limit 80) r),'[]') searches,
coalesce((select json_agg(r) from (select song_b_id id,count::float8 n from song_transitions where song_a_id=coalesce(${seed ?? null}::text,(select song_id::text from plays where user_id=${uid} order by played_at desc limit 1)) order by count desc) r),'[]') next,
coalesce((select json_agg(r) from (select genre,play_count::int n from user_time_profiles where user_id=${uid} and bucket=${bucket(hour)}) r),'[]') times,
coalesce((select genres from taste_preferences where user_id=${uid}),'{}'::text[]) preferences`,
    cached("taste-trends", 120000, async () =>
      Array.from(
        await sql<
          TasteData["trends"]
        >`select song_id id,count(*)::int n,count(*) filter(where played_at>now()-interval '48 hours')::int recent from plays where played_at>now()-interval '30 days' group by song_id order by recent desc`,
      ),
    ),
  ]);
  return { ...rows[0], trends };
}
export async function candidatesFor(
  profile: TasteProfile,
  data: TasteData,
  seed?: string,
) {
  const top = (map: Record<string, number>) =>
    Object.keys(map)
      .sort((a, b) => map[b] - map[a])
      .slice(0, 6);
  const genres = [
    ...data.preferences,
    ...top(profile.genres).map((g) => g.toLowerCase()),
  ];
  const artists = [
    ...top(profile.artists),
    ...data.searches.flatMap((h) => (h.artist ? [h.artist] : [])).slice(0, 8),
  ];
  const [popular, fresh, similar] = await Promise.all([
    listSongsShared({ sort: "popular", limit: 300 }),
    listSongsShared({ sort: "new", limit: 25 }),
    sql<
      { id: string }[]
    >`select id from songs where lower(genre)=any(${genres}::text[]) or primary_artist_id::text=any(${artists}::text[]) order by (primary_artist_id::text=any(${artists}::text[])) desc,plays desc limit 80`,
  ]);
  const ids = Array.from(
    new Set(
      [
        seed,
        ...data.next.slice(0, 35).map((x) => x.id),
        ...data.stats
          .sort((a, b) => b.decay - a.decay)
          .slice(0, 35)
          .map((x) => x.id),
        ...data.searches.map((h) => h.song).slice(0, 15),
        ...similar.map((s) => s.id),
        ...data.trends.slice(0, 40).map((x) => x.id),
        ...fresh.map((x) => x.id),
        ...popular.map((x) => x.id),
      ].filter((id): id is string => !!id && uuid.test(id)),
    ),
  ).slice(0, 300);
  const known = new Map([...popular, ...fresh].map((s) => [s.id, s]));
  for (const s of await listSongsByIds(ids.filter((id) => !known.has(id))))
    known.set(s.id, s);
  return ids
    .flatMap((id) => known.get(id) ?? [])
    .sort((a, b) => b.plays - a.plays);
}
