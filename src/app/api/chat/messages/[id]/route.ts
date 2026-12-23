import { changed } from "@/lib/chat-live";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    const rows = await db.$client`
      update chat_messages set deleted_at = now()
      where id = ${id} and user_id = ${user.id} and deleted_at is null
      returning conversation_id`;
    if (!rows.length) return fail("Message unavailable", 404);
    await changed(rows[0].conversation_id, "change");
    return ok({ deleted: true });
  });
}
