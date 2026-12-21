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
      values(${id},${user.id},now())
      on conflict(conversation_id,user_id)
      do update set updated_at = now()
      returning conversation_id`;
    if (!rows.length) return fail("Chat unavailable", 404);
    return ok({ typing: true });
  });
}
