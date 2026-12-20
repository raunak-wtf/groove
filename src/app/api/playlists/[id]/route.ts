import type { NextRequest } from "next/server";
import { asc,desc,eq,sql } from "drizzle-orm";
import { db } from "@/db";
import { playlists, playlistSongs, user } from "@/db/schema";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { listSongs } from "@/lib/queries";

/** Playlist detail — songs + owner. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireUser(req);
    const { id } = await params;

    const [p] = await db.select().from(playlists).where(eq(playlists.id, id)).limit(1);
    if (!p) return fail("Playlist not found", 404);
    if(p.removedAt||(p.userId!==session.user.id&&p.visibility==="private"))return fail("Playlist unavailable",404);

    const rows = await db
      .select({ songId: playlistSongs.songId })
      .from(playlistSongs)
      .where(eq(playlistSongs.playlistId, id))
      .orderBy(asc(playlistSongs.position),desc(playlistSongs.addedAt))
      .limit(500);

    const ids = rows.map((r) => r.songId);
    const { rows: songs } = ids.length
      ? await listSongs({ ids, limit: 500, currentUserId: session.user.id })
      : { rows: [] };

    const order = new Map(ids.map((id,i)=>[id,i]));
    songs.sort((a,b)=>order.get(a.id)!-order.get(b.id)!);
    const [owner] = await db.select({ name: user.name }).from(user).where(eq(user.id, p.userId)).limit(1);

    return ok({
      playlist: {
        id:p.id,description:p.description,visibility:p.visibility,pinned:p.pinned,folder:p.userId===session.user.id?p.folder:"",owner:p.userId===session.user.id,
        name: p.name,
        coverFileId: p.coverFileId,
        createdAt: p.createdAt.toISOString(),
        ownerName: owner?.name ?? "You",
        songs,
      },
    });
  });
}

/** Rename playlist. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireUser(req);
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const [p] = await db.select().from(playlists).where(eq(playlists.id, id)).limit(1);
    if (!p) return fail("Playlist not found", 404);
    if (p.userId !== session.user.id) return fail("Not your playlist", 403);

    const patch: Record<string, unknown> = {};
    if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim().slice(0, 100);
    if(body.coverFileId==="")patch.coverFileId=null;
    if(typeof body.coverFileId==="string" && /^[a-zA-Z0-9_-]{1,128}$/.test(body.coverFileId))patch.coverFileId=body.coverFileId;
    if(typeof body.pinned==="boolean")patch.pinned=body.pinned;
    if(typeof body.description==="string")patch.description=body.description.trim().slice(0,500);
    if(typeof body.folder==="string")patch.folder=body.folder.trim().slice(0,50);
    if(["public","private","link","collaborative"].includes(body.visibility))patch.visibility=body.visibility;
    if(body.restore===true)patch.removedAt=null;
    if(Array.isArray(body.order)){
      const ids:string[]=body.order;
      if(ids.length>500||new Set(ids).size!==ids.length||ids.some(s=>typeof s!=="string"))return fail("Invalid order");
      const changed=await db.$client.begin(async tx=>{
        await tx`select id from playlists where id=${id} for update`;
        const actual=await tx`select song_id from playlist_songs where playlist_id=${id}`;
        if(ids.length!==actual.length||actual.some(r=>!ids.includes(r.song_id)))return false;
        await tx`update playlist_songs ps set position=x.i-1 from unnest(${tx.array(ids)}::uuid[]) with ordinality as x(track,i) where ps.playlist_id=${id} and ps.song_id=x.track`;
        return true;
      });
      if(!changed)return fail("Playlist changed. Reopen it to refresh.",409);
    }

    if (Object.keys(patch).length) {
      await db.update(playlists).set(patch).where(eq(playlists.id, id));
    }
    return ok({ updated: true });
  });
}

/** Delete playlist. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const session = await requireUser(req);
    const { id } = await params;
    const [p] = await db.select().from(playlists).where(eq(playlists.id, id)).limit(1);
    if (!p) return fail("Playlist not found", 404);
    if (p.userId !== session.user.id) return fail("Not your playlist", 403);
    await db.update(playlists).set({removedAt:new Date(),visibility:"private"}).where(eq(playlists.id,id));
    return ok({ deleted: true });
  });
}
