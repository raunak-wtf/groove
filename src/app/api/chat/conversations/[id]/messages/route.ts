import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { parseMessageBody, serializeMessage } from "@/lib/chat";

const sql = db.$client;

async function memberConversation(id: string, userId: string) {
  const [member] = await sql`
    select c.id, c.direct_key,
      u.id as other_id, coalesce(cp.display_name, u.name) as other_name,
      u.image as other_image, cp.username as other_username
    from chat_conversations c
      join chat_members me on me.conversation_id = c.id and me.user_id = ${userId}
      join chat_members other on other.conversation_id = c.id and other.user_id <> ${userId}
      join "user" u on u.id = other.user_id
      left join chat_profiles cp on cp.user_id = other.user_id
      where c.id = ${id} and c.is_group = false`;
  return member ?? null;
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    const conversation = await memberConversation(id, user.id);
    if (!conversation) return fail("Chat unavailable", 404);

    const afterRaw = req.nextUrl.searchParams.get("after");
    if (afterRaw && !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.test(afterRaw)) {
      return fail("Invalid cursor");
    }
    const afterFilter = afterRaw ? sql`and m.created_at > ${afterRaw}::timestamptz` : sql``;

    const rows = await sql`
      select m.id, m.conversation_id as "conversationId", m.user_id as "userId",
        u.name as "userName", u.image as "userImage",
        m.content, m.reply_to_id as "replyToId", rm.content as "replyContent",
        ru.id as "replyUserId", ru.name as "replyUserName",
        m.attachment_file_id as "attachmentFileId", m.attachment_name as "attachmentName",
        m.attachment_mime as "attachmentMime", m.attachment_size as "attachmentSize",
        m.created_at as "createdAt",
        coalesce((
          select json_agg(json_build_object('emoji',r.emoji,'count',r.count,'mine',r.mine))
          from (
            select emoji, count(*)::int count, bool_or(user_id = ${user.id}) mine
            from chat_reactions where message_id = m.id group by emoji
          ) r
        ), '[]'::json) as reactions
      from chat_messages m
      join "user" u on u.id = m.user_id
      left join chat_messages rm on rm.id = m.reply_to_id
      left join "user" ru on ru.id = rm.user_id
      where m.conversation_id = ${id} and m.deleted_at is null
        ${afterFilter}
      order by m.created_at desc
      limit 100`;

    const [cursorRow] = await sql`
      select to_char(max(m.created_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor
      from chat_messages m
      where m.conversation_id = ${id} and m.deleted_at is null ${afterFilter}`;

    const typing = await sql`
      select u.id, u.name, u.image
      from chat_typing t
      join "user" u on u.id = t.user_id
      where t.conversation_id = ${id} and t.user_id <> ${user.id}
        and t.updated_at > now() - interval '4 seconds'`;

    return ok({
      conversation: {
        id: conversation.id,
        user: {
          id: conversation.other_id,
          username: conversation.other_username,
          name: conversation.other_name,
          image: conversation.other_image,
        },
      },
      messages: rows.map((row) => serializeMessage(row, row.reactions)).reverse(),
      cursor: cursorRow?.cursor ?? afterRaw,
      typing,
    });
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    const conversation = await memberConversation(id, user.id);
    if (!conversation) return fail("Chat unavailable", 404);

    const input = parseMessageBody(await req.json().catch(() => null));
    if (!input) return fail("Message required");
    if (input.replyToId) {
      const [reply] = await sql`
        select id from chat_messages
        where id = ${input.replyToId} and conversation_id = ${id} and deleted_at is null`;
      if (!reply) return fail("Reply unavailable", 404);
    }

    const inserted = await sql.begin(async (tx) => {
      const [row] = await tx`
        insert into chat_messages(
          conversation_id,user_id,content,reply_to_id,
          attachment_file_id,attachment_name,attachment_mime,attachment_size
        ) values(
          ${id},${user.id},${input.content},${input.replyToId},
          ${input.attachment?.fileId ?? null},${input.attachment?.name ?? null},
          ${input.attachment?.mime ?? null},${input.attachment?.size ?? null}
        ) returning id`;
      await tx`update chat_conversations set updated_at = now() where id = ${id}`;
      await tx`update chat_members set deleted_at = null where conversation_id = ${id}`;
      await tx`delete from chat_typing where conversation_id = ${id} and user_id = ${user.id}`;
      return row;
    });
    if (!inserted) return fail("Couldn’t send message", 500);

    const [row] = await sql`
      select m.id, m.conversation_id as "conversationId", m.user_id as "userId",
        u.name as "userName", u.image as "userImage",
        m.content, m.reply_to_id as "replyToId",
        m.attachment_file_id as "attachmentFileId", m.attachment_name as "attachmentName",
        m.attachment_mime as "attachmentMime", m.attachment_size as "attachmentSize",
        m.created_at as "createdAt"
      from chat_messages m join "user" u on u.id = m.user_id
      where m.id = ${inserted.id}`;
    return ok({ message: serializeMessage(row, []) }, 201);
  });
}
