import type { NextRequest } from "next/server";
import { desc, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { artists, blends, jams, likes, songs, user } from "@/db/schema";
import { handle, ok } from "@/lib/api";
import { requireContentViewer } from "@/lib/session";
import { playStats } from "@/lib/play-stats";

/** Admin dashboard stats. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireContentViewer(req);

    const [playback, [totals], recentUsers, topSongs] = await Promise.all([
      playStats(db.$client),
      db.select({
        users: sql<number>`(select count(*)::int from ${user})`,
        artists: sql<number>`(select count(*)::int from ${artists})`,
        songs: sql<number>`(select count(*)::int from ${songs})`,
        likes: sql<number>`(select count(*)::int from ${likes})`,
        blends: sql<number>`(select count(*)::int from ${blends})`,
        activeJams: sql<number>`(select count(*)::int from ${jams} where ${isNull(jams.endedAt)})`,
      }).from(sql`(select 1) as dashboard`),
      db
        .select({
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          createdAt: user.createdAt,
        })
        .from(user)
        .orderBy(desc(user.createdAt))
        .limit(8),
      db
        .select({
          id: songs.id,
          title: songs.title,
          plays: songs.plays,
          artistName: artists.name,
        })
        .from(songs)
        .innerJoin(artists, eq(artists.id, songs.primaryArtistId))
        .orderBy(desc(songs.plays))
        .limit(5),
    ]);

    return ok({
      totals: { ...totals, plays: playback.total },
      playback,
      recentUsers: recentUsers.map((u) => ({ ...u, createdAt: u.createdAt.toISOString() })),
      topSongs,
    });
  });
}
