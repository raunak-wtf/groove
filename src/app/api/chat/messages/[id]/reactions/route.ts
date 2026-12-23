import { changed } from "@/lib/chat-live";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { parseReaction } from "@/lib/chat";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    const emoji = parseReaction(await req.json().catch(() => null));
    if (!emoji) return fail("Invalid reaction");

    const [message] = await db.$client`
      select m.id, m.conversation_id from chat_visible_messages m
      join chat_members member on member.conversation_id = m.conversation_id
      where m.id = ${id} and member.user_id = ${user.id} and not exists (select 1 from chat_hidden h where h.user_id = ${user.id} and h.message_id = m.id)
        and m.deleted_at is null`;
    if (!message) return fail("Message unavailable", 404);

    let removed = false;
    await db.$client.begin(async (tx) => {
      const deleted = await tx`
        delete from chat_reactions
        where message_id = ${id} and user_id = ${user.id} and emoji = ${emoji}
        returning message_id`;
      removed = deleted.length > 0;
      if (!removed) {
        await tx`
          insert into chat_reactions(message_id,user_id,emoji)
          values(${id},${user.id},${emoji})
          on conflict do nothing`;
      }
    });

    const reactions = await db.$client`
      select emoji, count(*)::int count, bool_or(user_id = ${user.id}) mine
      from chat_reactions where message_id = ${id} group by emoji order by emoji`;
    await changed(message.conversation_id, "change");
    return ok({ removed, reactions });
  });
}
