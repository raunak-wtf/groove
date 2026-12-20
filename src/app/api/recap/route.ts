import type { NextRequest } from "next/server";
import { db } from "@/db";
import { handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { listSongsByIds } from "@/lib/queries";
const sql = db.$client;
export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const month = req.nextUrl.searchParams.get("period") === "month";
    const start = new Date();
    start.setUTCDate(1);
    start.setUTCHours(0, 0, 0, 0);
    if (!month) start.setUTCMonth(0);
    const [totals, artists, top, history] = await Promise.all([
      sql`select count(*)::int plays,count(distinct song_id)::int tracks,count(distinct date(played_at at time zone 'UTC'))::int days from plays where user_id=${user.id} and played_at>=${start.toISOString()}`,
      sql`select a.name,count(*)::int plays from plays p join songs s on p.song_id=s.id join artists a on a.id=s.primary_artist_id where p.user_id=${user.id} and played_at>=${start.toISOString()} group by a.id order by plays desc limit 5`,
      sql`select song_id,count(*)::int n from plays where user_id=${user.id} and played_at>=${start.toISOString()} group by song_id order by n desc limit 10`,
      sql`select song_id,played_at,title from plays join songs on songs.id=plays.song_id where user_id=${user.id} and played_at>=${start.toISOString()} order by played_at desc limit 100`,
    ]);
    return ok({
      totals: totals[0],
      artists,
      history,
      tracks: await listSongsByIds(
        top.map((s) => s.song_id),
        user.id,
      ),
    });
  });
}
