import type { Sql, TransactionSql } from "postgres";

// Both sources use the same calendar boundaries regardless of server timezone.
export async function playStats(sql: Sql | TransactionSql) {
  const [counts, topYoutube] = await Promise.all([
    sql<{ source: string; today: number; month: number; total: number }[]>`
      with bounds as (
        select date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' as day_start,
               date_trunc('month', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata' as month_start
      )
      select source, count(*)::int as total,
        (count(*) filter (where played_at >= day_start))::int as today,
        (count(*) filter (where played_at >= month_start))::int as month
      from (
        select 'catalog' as source, played_at from plays
        union all
        select 'youtube', played_at from youtube_plays
      ) events cross join bounds group by source`,
    sql<{ id: string; title: string; artistName: string; plays: number }[]>`
      with ranked as (
        select video_id, count(*)::int as plays from youtube_plays
        group by video_id order by plays desc, video_id limit 5
      )
      select r.video_id as id, m.title, m.artist as "artistName", r.plays
      from ranked r cross join lateral (
        select title, artist from mobile_tracks where video_id = r.video_id and played_at is not null
        order by played_at desc, user_id limit 1
      ) m order by r.plays desc, r.video_id`,
  ]);
  const bySource = (source: string) => counts.find(row => row.source === source) ?? { total: 0, today: 0, month: 0 };
  const catalog = bySource("catalog");
  const youtube = bySource("youtube");
  return { catalog, youtube, topYoutube, total: catalog.total + youtube.total };
}
