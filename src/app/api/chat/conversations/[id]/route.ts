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
      update chat_members set deleted_at = now()
      where conversation_id = ${id} and user_id = ${user.id}
      returning conversation_id`;
    if (!rows.length) return fail("Chat unavailable", 404);
    await changed(id, "change", [user.id]);
    return ok({ deleted: true });
  });
}
