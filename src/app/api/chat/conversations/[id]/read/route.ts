import { changed } from "@/lib/chat-live";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail("Invalid request");
    const through = body.through;
    if (through !== undefined && (typeof through !== "string" ||
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(through))) {
      return fail("Invalid read marker");
    }
    const rows = through
      ? await db.$client`
          update chat_members me set last_read_at = greatest(me.last_read_at, m.created_at)
          from chat_visible_messages m
          where me.conversation_id = ${id} and me.user_id = ${user.id}
            and m.id = ${through} and m.conversation_id = me.conversation_id
            and m.user_id <> me.user_id
          returning me.conversation_id`
      : await db.$client`
          update chat_members set last_read_at = now()
          where conversation_id = ${id} and user_id = ${user.id}
          returning conversation_id`;
    if (!rows.length) return fail("Chat unavailable", 404);
    await changed(id, "read");
    return ok({ read: true });
  });
}
