import { after, type NextRequest } from "next/server";
import { db } from "@/db";
import { requireUser } from "@/lib/session";
import { handle, fail, ok } from "@/lib/api";
import { listSongsByIds } from "@/lib/queries";
import {
  parseQueue,
  parseTrack,
  hydrate,
  songId,
  videoId,
  type TrackRef,
} from "@/lib/mobile-sync";

import { invalidate } from "@/lib/server-cache";
import { bumpFeedVersion } from "@/lib/feed-events";
const sql = db.$client;
export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const uid = user.id;
    const p = req.nextUrl.searchParams;
    const view = p.get("view");
    const playlist = p.get("playlist") || "";
    let refs: TrackRef[] = [],
      index = 0,
      position = 0;
    if (view === "queue") {
      const [q] =
        await sql`select queue,current_index,position_ms from mobile_queue where user_id=${uid}`;
      if (q) {
        refs = q.queue;
        index = q.current_index;
        position = q.position_ms;
      }
    } else if (view === "playlist") {
      if (!songId.test(playlist)) return fail("Invalid playlist");
      const [owner] =
        await sql`select id from playlists where user_id=${uid} and id=${playlist} and removed_at is null`;
      if (!owner) return fail("Playlist unavailable", 404);
      const [local, external] = await Promise.all([
        sql`select song_id::text id from playlist_songs where playlist_id=${playlist} order by position,added_at desc limit 500`,
        sql`select t.video_id id,t.title,t.artist,t.duration from mobile_playlist_tracks m join mobile_tracks t using(user_id,video_id)
        where m.playlist_id=${playlist} and m.user_id=${uid} order by m.added_at desc limit 500`,
      ]);
      refs = [...external, ...local] as TrackRef[];
    } else if (view === "history" || view === "likes") {
      const history = view === "history";
      const local = history
        ? sql`select song_id::text id,max(played_at) stamp from plays where user_id=${uid} group by song_id order by stamp desc limit 100`
        : sql`select song_id::text id,created_at stamp from likes where user_id=${uid} order by stamp desc limit 100`;
      const column = sql(history ? "played_at" : "liked_at");
      const [tracks, yt] = await Promise.all([
        local,
        sql`select video_id id,title,artist,duration,${column} stamp from mobile_tracks where user_id=${uid} and ${column} is not null order by stamp desc limit 100`,
      ]);
      refs = [...tracks, ...yt]
        .sort((a, b) => +b.stamp - +a.stamp)
        .slice(0, 100) as TrackRef[];
    } else return fail("Unknown collection");
    const ids = refs.map((t) => t.id);
    const [songs, likes] = await Promise.all([
      listSongsByIds([...new Set(ids.filter((id) => songId.test(id)))], uid),
      ids.some((id) => videoId.test(id))
        ? sql`select video_id from mobile_tracks where user_id=${uid} and liked_at is not null and video_id in ${sql(ids)}`
        : [],
    ]);
    const result = hydrate(
      refs,
      songs,
      new Set(likes.map((t) => t.video_id)),
      index,
    );
    return ok({ ...result, position: result.index < 0 ? 0 : position });
  });
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const { user, session } = await requireUser(req);
    const uid = user.id;
    if (Number(req.headers.get("content-length")) > 300000)
      return fail("Payload too large", 413);
    const b = await req.json().catch(() => null);
    if (!b || typeof b !== "object") return fail("Invalid request");
    if (b.action === "queue") {
      const q = parseQueue(b);
      if (!q) return fail("Invalid queue");
      const updated =
        await sql`insert into mobile_queue(user_id,writer,queue,current_index,position_ms)
      values(${uid},${session.id},${JSON.stringify(q.queue)}::jsonb,${q.index},${q.position})
      on conflict(user_id) do update set writer=excluded.writer,queue=excluded.queue,current_index=excluded.current_index,
      position_ms=excluded.position_ms,updated_at=now() where ${q.active} or mobile_queue.writer=excluded.writer returning user_id`;
      return ok({ updated: !!updated.length });
    }
    const t = parseTrack(b.track);
    if (
      !t ||
      !videoId.test(t.id) ||
      !["play", "like", "unlike", "add", "remove"].includes(b.action)
    )
      return fail("Invalid track action");
    const list = b.action === "add" || b.action === "remove";
    if (list && (typeof b.playlist !== "string" || !songId.test(b.playlist)))
      return fail("Invalid playlist");
    const response = await sql.begin(async (tx) => {
      if (list) {
        const [owner] =
          await tx`select id from playlists where id=${b.playlist} and user_id=${uid} and removed_at is null for update`;
        if (!owner) return fail("Playlist unavailable", 404);
        if (b.action === "remove") {
          await tx`delete from mobile_playlist_tracks where playlist_id=${b.playlist} and user_id=${uid} and video_id=${t.id}`;
          return ok({ updated: true });
        }
        const [count] =
          await tx`select count(*)::int n from mobile_playlist_tracks where playlist_id=${b.playlist}`;
        if (count.n >= 500) return fail("Playlist full", 409);
      }
      if (b.action === "unlike") {
        await tx`update mobile_tracks set liked_at=null where user_id=${uid} and video_id=${t.id}`;
      } else {
        await tx`insert into mobile_tracks(user_id,video_id,title,artist,duration,played_at,liked_at)
      values(${uid},${t.id},${t.title!},${t.artist!},${t.duration!},case when ${b.action === "play"} then now() end,case when ${b.action === "like"} then now() end)
      on conflict(user_id,video_id) do update set title=excluded.title,artist=excluded.artist,duration=excluded.duration,
      played_at=coalesce(excluded.played_at,mobile_tracks.played_at),liked_at=coalesce(excluded.liked_at,mobile_tracks.liked_at)`;
        if (list)
          await tx`insert into mobile_playlist_tracks(playlist_id,user_id,video_id) values(${b.playlist},${uid},${t.id}) on conflict do nothing`;
      }
      return ok({ updated: true });
    });
    if (b.action === "play" && response.ok)
      after(async () => {
        const [result] =
          await sql`select publish_approved_recording(${t.id}) as published`;
        if (result.published) {
          await Promise.all(
            ["artists:", "songs:", "public-songs:"].map((prefix) =>
              invalidate(prefix),
            ),
          );
          await bumpFeedVersion();
        }
      });
    return response;
  });
}
