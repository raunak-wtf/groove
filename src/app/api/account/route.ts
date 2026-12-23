import { authOptions } from "@/lib/auth-options";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { handle, ok, fail } from "@/lib/api";
import { requireUser } from "@/lib/session";
const sql = db.$client;
export function GET(req: NextRequest) {
  return handle(async () => {
    const { user, session } = await requireUser(req);
    if (req.nextUrl.searchParams.has("export")) {
      const uid = user.id;
      const [likes, plays, follows, playlists, signals, profile, contacts, externalTracks, externalPlaylistTracks, queue] = await Promise.all([
        sql`select song_id from likes where user_id=${uid}`,
        sql`select song_id,played_at from plays where user_id=${uid} order by played_at desc`,
        sql`select artist_id from follows where user_id=${uid}`,
        sql`select p.name,p.description,p.folder,p.visibility,ps.song_id from playlists p left join playlist_songs ps on ps.playlist_id=p.id where p.user_id=${uid} order by p.id,ps.position,ps.added_at desc`,
        sql`select * from listener_signals where user_id=${uid}`,
        sql`select * from listener_settings where user_id=${uid}`,
        sql`select target_id from listener_follows where user_id=${uid}`,
        sql`select video_id,title,artist,duration,played_at,liked_at from mobile_tracks where user_id=${uid}`,
        sql`select m.playlist_id,p.name,m.video_id,m.added_at from mobile_playlist_tracks m join playlists p on p.id=m.playlist_id where m.user_id=${uid} and p.user_id=${uid}`,
        sql`select queue,current_index,position_ms,updated_at from mobile_queue where user_id=${uid}`,
      ]);
      return Response.json(
        { user, likes, plays, follows, playlists, signals, profile, contacts, externalTracks, externalPlaylistTracks, queue },
        {
          headers: {
            "Content-Disposition": "attachment; filename=groove-library.json",
            "Cache-Control": "no-store",
          },
        },
      );
    }
    const sessions =
      await sql`select id,user_agent,created_at,id=${session.id} as current from session where user_id=${user.id} and expires_at>now() order by created_at desc`;
    const hidden =
      await sql`select s.id,s.title from listener_signals l join songs s on s.id=l.song_id where l.user_id=${user.id} and l.hidden`;
    const options = authOptions();
    const [google] = options.google
      ? await sql`select 1 from account where user_id=${user.id} and provider_id='google' limit 1`
      : [];
    return ok({ sessions, hidden, email: options.email, google: options.google, googleLinked: !!google });
  });
}
export function DELETE(req: NextRequest) {
  return handle(async () => {
    const { user, session } = await requireUser(req);
    const id = req.nextUrl.searchParams.get("id");
    if (!id || id === session.id) return fail("Use Sign out for this session");
    await sql`delete from session where user_id=${user.id} and id=${id}`;
    return ok({ revoked: true });
  });
}
