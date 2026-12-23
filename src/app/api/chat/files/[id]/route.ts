import type { NextRequest } from "next/server";
import { db } from "@/db";
import { requireUser } from "@/lib/session";
import { readStoredFile } from "@/lib/storage";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { user } = await requireUser(req);
    const { id } = await params;
    const [allowed] = await db.$client`
      select 1
      from chat_visible_messages m
      join chat_members member on member.conversation_id = m.conversation_id
      where m.attachment_file_id = ${id} and member.user_id = ${user.id}
        and not exists (select 1 from chat_hidden h where h.user_id = ${user.id} and h.message_id = m.id)
        and m.deleted_at is null and member.deleted_at is null
      limit 1`;
    if (!allowed) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

    const response = await readStoredFile(id, req.headers.get("range"), req.signal);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch {
    return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
