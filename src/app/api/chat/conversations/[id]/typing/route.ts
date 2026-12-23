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
    const rows = await db.$client`
      insert into chat_typing(conversation_id,user_id,updated_at)
      select conversation_id, user_id, now() from chat_members
      where conversation_id = ${id} and user_id = ${user.id} and deleted_at is null
      on conflict(conversation_id,user_id)
      do update set updated_at = now()
      returning conversation_id`;
    if (!rows.length) return fail("Chat unavailable", 404);
    await changed(id, "typing", undefined, user.id);
    return ok({ typing: true });
  });
}
