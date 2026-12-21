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
      returning id`;
    if (!rows.length) return fail("Message unavailable", 404);
    return ok({ deleted: true });
  });
}
