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
    const rows = await db.$client.begin(async tx => {
      if (!(await tx`select id from chat_conversations where id=${id} and not is_group for update`).length) return [];
      await tx`delete from chat_scheduled where conversation_id=${id} and user_id=${user.id}`;
      return tx`
      update chat_members set deleted_at = now()
      where conversation_id = ${id} and user_id = ${user.id}
      returning conversation_id`;
    });
    if (!rows.length) return fail("Chat unavailable", 404);
    await changed(id, "change", [user.id]);
    return ok({ deleted: true });
  });
}
