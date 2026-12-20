import type { NextRequest } from "next/server";
import { db } from "@/db";
import { handle, ok, fail } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { listSongsByIds } from "@/lib/queries";

const sql = db.$client;
export function GET(req: NextRequest) {
  return handle(async () => {
    const { user, session } = await requireUser(req);
    const from = req.nextUrl.searchParams.get("from");
    if (from) {
      const [row] =
        await sql`select queue,current_id,position_sec from listening_devices d join session s on s.id=d.session_id where d.session_id=${from} and d.user_id=${user.id} and s.expires_at>now()`;
      if (!row) return fail("Device unavailable", 404);
      return ok({
        songs: await listSongsByIds(row.queue, user.id),
        id: row.current_id,
        seconds: row.position_sec,
      });
    }
    const devices =
      await sql`select d.session_id id,d.name,d.current_id,d.position_sec,d.playing,d.updated_at,t.title from listening_devices d join session s on s.id=d.session_id join songs t on t.id=d.current_id where d.user_id=${user.id} and s.expires_at>now() and d.session_id<>${session.id} order by d.updated_at desc`;
    return ok({ devices });
  });
}
export function POST(req: NextRequest) {
  return handle(async () => {
    const { user, session } = await requireUser(req);
    const b = await req.json();
    if (b.target) {
      if (!["play", "pause", "next"].includes(b.command)) return fail("Unknown command");
      const rows =
        await sql`update listening_devices set command=${b.command} where user_id=${user.id} and session_id=${b.target} and updated_at>now()-interval '30 seconds' returning session_id`;
      return rows.length ? ok({ sent: true }) : fail("Device offline", 409);
    }
    if (
      !Array.isArray(b.queue) ||
      b.queue.length > 500 ||
      !b.queue.includes(b.id) ||
      b.queue.some((id: unknown) => typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) ||
      !Number.isFinite(b.position) ||
      b.position < 0 ||
      b.position > 86400
    )
      return fail("Invalid snapshot");
    const command = await sql.begin(async (tx) => {
      const [pending] =
        await tx`select command,updated_at>now()-interval '30 seconds' as fresh from listening_devices where session_id=${session.id} and user_id=${user.id} for update`;
      await tx`insert into listening_devices(session_id,user_id,name,queue,current_id,position_sec,playing)
     values(${session.id},${user.id},${String(b.name).slice(0, 60)},${JSON.stringify(b.queue)}::jsonb,${b.id},${b.position},${!!b.playing})
     on conflict(session_id) do update set queue=excluded.queue,name=excluded.name,current_id=excluded.current_id,position_sec=excluded.position_sec,playing=excluded.playing,command=null,updated_at=now()`;
      return pending?.fresh ? pending.command : null;
    });
    return ok({ command });
  });
}
