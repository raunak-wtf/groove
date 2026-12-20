import type { NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { playlists, playlistSongs, songs } from "@/db/schema";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";

/** Add a song to playlist. Body: { songId } */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireUser(req);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const songId = (body.songId ?? "").toString();
    if (!songId) return fail("Song required", 400);

    const [p] = await db.select().from(playlists).where(eq(playlists.id, id)).limit(1);
    if (!p) return fail("Playlist not found", 404);
    if (p.removedAt||(p.userId !== session.user.id && p.visibility!=="collaborative")) return fail("Not your playlist", 403);

    const [s] = await db.select({ id: songs.id }).from(songs).where(eq(songs.id, songId)).limit(1);
    if (!s) return fail("Song not found", 404);

    const added=await db.$client.begin(async tx=>{
      const [locked]=await tx`select user_id,visibility,removed_at from playlists where id=${id} for update`;
      if(!locked||locked.removed_at||(locked.user_id!==session.user.id&&locked.visibility!=="collaborative"))return false;
      const [count]=await tx`select count(*)::int n from playlist_songs where playlist_id=${id}`;
      if(count.n>=500)return false;
      const rows=await tx`insert into playlist_songs (playlist_id,song_id,position)
        select ${id},${songId},coalesce(min(position),0)-1 from playlist_songs where playlist_id=${id} on conflict do nothing returning id`;
      return rows.length>0;
    });
    if(!added)return fail("Already added or playlist full",409);
    return ok({ added: true }, 201);
  });
}

/** Remove song from playlist. ?songId= */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireUser(req);
    const { id } = await params;
    const songId = new URL(req.url).searchParams.get("songId") ?? "";
    if (!songId) return fail("Song required", 400);

    const [p] = await db.select().from(playlists).where(eq(playlists.id, id)).limit(1);
    if (!p) return fail("Playlist not found", 404);
    if (p.userId !== session.user.id) return fail("Not your playlist", 403);

    await db
      .delete(playlistSongs)
      .where(and(eq(playlistSongs.playlistId, id), eq(playlistSongs.songId, songId)));
    return ok({ removed: true });
  });
}
