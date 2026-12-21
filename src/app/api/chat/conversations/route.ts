import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { serializeMessage } from "@/lib/chat";

const sql = db.$client;

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const rows = await sql`
      select c.id, c.updated_at,
        other.user_id as other_id, u.name as other_name, u.image as other_image,
        lm.id as last_id, lm.user_id as last_user_id, lm.content as last_content,
        lm.attachment_file_id as last_attachment_file_id, lm.attachment_name as last_attachment_name,
        lm.attachment_mime as last_attachment_mime, lm.attachment_size as last_attachment_size,
        lm.created_at as last_created_at,
        (
          select count(*)::int from chat_messages unread
          where unread.conversation_id = c.id
            and unread.user_id <> ${user.id}
            and unread.created_at > coalesce(me.last_read_at, '-infinity'::timestamptz)
            and unread.deleted_at is null
        ) as unread
      from chat_conversations c
      join chat_members me on me.conversation_id = c.id and me.user_id = ${user.id}
      join chat_members other on other.conversation_id = c.id and other.user_id <> ${user.id}
      join "user" u on u.id = other.user_id
      left join lateral (
        select * from chat_messages
        where conversation_id = c.id and deleted_at is null
        order by created_at desc limit 1
      ) lm on true
      where c.is_group = false
      order by coalesce(lm.created_at, c.updated_at) desc
      limit 100`;

    return ok({
      conversations: rows.map((row) => {
        const last = row.last_id
          ? serializeMessage({
              id: row.last_id,
              conversationId: row.id,
              userId: row.last_user_id,
              userName: row.other_name,
              userImage: row.other_image,
              content: row.last_content,
              attachmentFileId: row.last_attachment_file_id,
              attachmentName: row.last_attachment_name,
              attachmentMime: row.last_attachment_mime,
              attachmentSize: row.last_attachment_size,
              createdAt: row.last_created_at,
            })
          : null;
        return {
          id: row.id,
          user: {
            id: row.other_id,
            name: row.other_name,
            image: row.other_image,
          },
          lastMessage: last,
          unread: row.unread,
          updatedAt: row.updated_at,
        };
      }),
    });
  });
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const body = await req.json().catch(() => null);
    const target = body?.user;
    if (typeof target !== "string" || target === user.id) return fail("Invalid contact");

    const [recipient] = await sql`
      select u.id from "user" u
      join listener_settings l on l.user_id = u.id
      where u.id = ${target} and l.public_profile`;
    if (!recipient) return fail("Contact unavailable", 404);

    const directKey = [user.id, target].sort().join(":");
    let conversationId: string | undefined;
    await sql.begin(async (tx) => {
      const [existing] = await tx`
        select id from chat_conversations where direct_key = ${directKey} for update`;
      if (existing) {
        conversationId = existing.id;
        return;
      }
      const [created] = await tx`
        insert into chat_conversations(direct_key, is_group, created_by)
        values(${directKey}, false, ${user.id})
        on conflict(direct_key) do nothing
        returning id`;
      conversationId = created?.id;
      if (conversationId) {
        await tx`insert into chat_members(conversation_id,user_id)
          values(${conversationId},${user.id}),(${conversationId},${target})
          on conflict do nothing`;
      }
    });
    if (!conversationId) {
      const [existing] = await sql`select id from chat_conversations where direct_key = ${directKey}`;
      if (!existing) return fail("Couldn’t open chat", 500);
      conversationId = existing.id;
    }
    return ok({ conversation: { id: conversationId } });
  });
}
