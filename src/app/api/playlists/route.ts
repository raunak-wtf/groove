import type { NextRequest } from "next/server";
import { and,isNull,isNotNull,desc,eq,sql } from "drizzle-orm";
import { db } from "@/db";
import { playlists, playlistSongs, songs, user } from "@/db/schema";
import { handle, ok, fail } from "@/lib/api";
import { requireUser } from "@/lib/session";

/** List user's playlists with song counts. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const session = await requireUser(req);
    const rows = await db
      .select({
        id: playlists.id, pinned:playlists.pinned,folder:playlists.folder,visibility:playlists.visibility,description:playlists.description,
        name: playlists.name,
        coverFileId: playlists.coverFileId,
        createdAt: playlists.createdAt,
        songCount: sql<number>`(select count(*)::int from ${playlistSongs} ps where ps.playlist_id = ${playlists.id})`,
      })
      .from(playlists)
      .where(and(eq(playlists.userId, session.user.id),req.nextUrl.searchParams.has("trash")?isNotNull(playlists.removedAt):isNull(playlists.removedAt)))
      .orderBy(desc(playlists.pinned),desc(playlists.createdAt))
      .limit(100);
    return ok({ playlists: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) });
  });
}

/** Create a playlist. Body: { name } */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const session = await requireUser(req);
    const body = await req.json().catch(() => ({}));
    const name = (body.name ?? "").toString().trim().slice(0, 100) || "My Playlist";
    const ids:string[]=Array.isArray(body.songIds)?[...new Set<string>(body.songIds)]:[];
    if(ids.length>500||ids.some(i=>typeof i!=="string"||!/^[a-f0-9-]{36}$/i.test(i)))return fail("Invalid track list");
    const p=await db.transaction(async tx=>{
      const [row]=await tx.insert(playlists).values({userId:session.user.id,name}).returning();
      if(ids.length)await tx.insert(playlistSongs).values(ids.map((songId,position)=>({playlistId:row.id,songId,position})));
      return row;
    });
    return ok({playlist:{...p,songCount:ids.length}},201);
  });
}
