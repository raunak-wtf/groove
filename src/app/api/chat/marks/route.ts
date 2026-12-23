import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { serializeMessage } from "@/lib/chat";

const sql = db.$client;

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const thread = req.nextUrl.searchParams.get("thread");
    const offset = Number(req.nextUrl.searchParams.get("offset") ?? 0);
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > 1000000 ||
      (thread !== null &&
        !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(thread))
    )
      return fail("Invalid page");
    const filter = thread
      ? sql`m.conversation_id = ${thread} and m.pinned_at is not null`
      : sql`s.user_id is not null`;
    const order = thread ? sql`m.pinned_at` : sql`s.saved_at`;
    const rows = await sql`
      select m.id,m.conversation_id as "conversationId",m.user_id as "userId",
        coalesce(p.display_name,u.name) as "userName", m.content,
        m.reply_to_id as "replyToId", m.created_at as "createdAt",m.edited_at as "editedAt",
        m.attachment_file_id as "attachmentFileId",m.attachment_name as "attachmentName",
        m.attachment_mime as "attachmentMime",m.attachment_size as "attachmentSize",
        m.pinned_at is not null as pinned, s.user_id is not null as saved
      from chat_visible_messages m
      join chat_members me on me.conversation_id=m.conversation_id and me.user_id=${user.id}
      join "user" u on u.id=m.user_id
      left join chat_profiles p on p.user_id=u.id
      left join chat_saved s on s.user_id=me.user_id and s.message_id=m.id
      where me.deleted_at is null and m.deleted_at is null and ${filter}
        and not exists (select 1 from chat_hidden h where h.user_id=me.user_id and h.message_id=m.id)
      order by ${order} desc,m.id desc limit 50 offset ${offset}`;
    return ok({ messages: rows.map((row) => serializeMessage(row, [])) });
  });
}
