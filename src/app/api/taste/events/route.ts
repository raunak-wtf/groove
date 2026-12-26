import type { NextRequest } from "next/server";
import { db } from "@/db";
import { requireUser } from "@/lib/session";
import { fail, handle, ok } from "@/lib/api";
import { parseEvent } from "@/lib/taste-events";
const sql = db.$client;
export function POST(req: NextRequest) {
  return handle(async () => {
    const {
      user: { id: uid },
    } = await requireUser(req);
    if (Number(req.headers.get("content-length")) > 65536)
      return fail("Batch too large", 413);
    const body = await req.json().catch(() => null);
    if (
      !Array.isArray(body?.events) ||
      !body.events.length ||
      body.events.length > 40
    )
      return fail("Invalid event batch");
    const events = body.events
      .map((e: unknown) => parseEvent(e))
      .filter(Boolean);
    if (!events.length) return fail("Invalid events");
    await sql`with batch as (
 select * from jsonb_to_recordset(${JSON.stringify(events)}::jsonb) as x(event uuid,session uuid,at timestamptz,query text,artist text,song text,previous text,completed real,skipped boolean,early boolean,starter boolean,bucket smallint)
 ), searches as (
 insert into user_searches(user_id,event_id,query,clicked_song_id,clicked_artist_id,created_at)
 select ${uid},event,query,song,artist,at from batch where query is not null on conflict do nothing
 ), accepted as (
 insert into taste_events(user_id,event_id,session_id,song_id,previous_id,completed,skipped,early,starter,bucket,created_at)
 select ${uid},event,session,song,previous,completed,skipped,early,starter,bucket,at from batch where query is null
 on conflict do nothing returning previous_id,song_id,skipped,completed
 )
 insert into song_transitions(song_a_id,song_b_id,count)
 select previous_id,song_id,count(*) from accepted where previous_id<>song_id and not skipped and completed>0
 group by previous_id,song_id order by previous_id,song_id
 on conflict(song_a_id,song_b_id) do update set count=song_transitions.count+excluded.count,updated_at=now()`;
    return ok({ accepted: events.length });
  });
}
