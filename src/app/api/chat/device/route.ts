import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { session } = await requireUser(req);
    if (!process.env.GROOVE_FCM_PROJECT) return fail("Push unavailable", 503);
    const body = await req.json().catch(() => null);
    const token = body?.token;
    if (typeof token !== "string" || !/^[A-Za-z0-9:_-]{32,2048}$/.test(token))
      return fail("Invalid device token");
    await db.$client.begin(async tx => {
      await tx`delete from chat_devices where token = ${token} and session_id <> ${session.id}`;
      await tx`insert into chat_devices(session_id, token) values (${session.id}, ${token})
        on conflict (session_id) do update set token = excluded.token, updated_at = now()`;
    });
    return ok({ registered: true });
  });
}
