import { after } from "next/server";
import { pushChat } from "@/lib/chat-push";
import { changed, chatLive } from "@/lib/chat-live";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { parseMessageBody, serializeMessage } from "@/lib/chat";

const sql = db.$client;

async function memberConversation(id: string, userId: string) {
  const [member] = await sql`
    select c.id, to_char(cp.last_seen_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as last_seen_at,
      (other.deleted_at is null and me.deleted_at is null and
       exists(select 1 from chat_visible_messages m where m.conversation_id=c.id and m.user_id=me.user_id and m.deleted_at is null) and
       exists(select 1 from chat_visible_messages m where m.conversation_id=c.id and m.user_id=other.user_id and m.deleted_at is null)) as visible, c.direct_key, to_char(other.last_read_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as peer_read_at,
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

    const handlesExpiry = req.headers.get("x-groove-expiry") === "1";
    const afterRaw = req.nextUrl.searchParams.get("after");
    if (afterRaw && !/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$/.test(afterRaw)) {
      return fail("Invalid cursor");
    }
    const before = req.nextUrl.searchParams.get("before");
    if (before && (afterRaw || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(before))) {
      return fail("Invalid page", 400);
    }
    const older = before ? sql`and (m.created_at, m.id) < (
      select created_at, id from chat_visible_messages where id = ${before} and conversation_id = ${id}
    )` : sql``;
    // Bind as text first so postgres.js does not round the cursor to JavaScript milliseconds.
    const afterFilter = afterRaw ? sql`and m.created_at > ${afterRaw}::text::timestamptz` : sql``;

    const rows = await sql`
      select m.id, m.conversation_id as "conversationId", m.user_id as "userId",
        coalesce(author.display_name, u.name) as "userName", u.image as "userImage",
        case when m.expires_at is null or ${handlesExpiry}::boolean then m.content
          else 'Update Groove to view this disappearing message' end as content,
        m.reply_to_id as "replyToId", rm.content as "replyContent",
        ru.id as "replyUserId", coalesce(reply_author.display_name, ru.name) as "replyUserName",
        m.attachment_file_id as "attachmentFileId", m.attachment_name as "attachmentName",
        m.attachment_mime as "attachmentMime", m.attachment_size as "attachmentSize",
        m.pinned_at is not null as pinned,
        exists(select 1 from chat_saved s where s.user_id=${user.id} and s.message_id=m.id) as saved,
        m.expires_at as "expiresAt", m.edited_at as "editedAt", m.forwarded, m.created_at as "createdAt",
        to_char(m.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as cursor,
        coalesce((
          select json_agg(json_build_object('emoji',r.emoji,'count',r.count,'mine',r.mine))
          from (
            select emoji, count(*)::int count, bool_or(user_id = ${user.id}) mine
            from chat_reactions where message_id = m.id group by emoji
          ) r
        ), '[]'::json) as reactions
      from chat_visible_messages m
      join "user" u on u.id = m.user_id
      left join chat_profiles author on author.user_id = m.user_id
      left join chat_visible_messages rm on rm.id = m.reply_to_id and rm.expires_at is null and rm.deleted_at is null and rm.conversation_id = m.conversation_id
        and not exists (select 1 from chat_hidden h where h.user_id = ${user.id} and h.message_id = rm.id)
      left join "user" ru on ru.id = rm.user_id
      left join chat_profiles reply_author on reply_author.user_id = rm.user_id
      where not exists (select 1 from chat_hidden h where h.user_id = ${user.id} and h.message_id = m.id)
        and m.conversation_id = ${id} and m.deleted_at is null
        ${afterFilter} ${older}
      order by m.created_at desc, m.id desc
      limit 100`;

    const typing = await sql`
      select u.id, coalesce(p.display_name, u.name) as name, u.image
      from chat_typing t
      join "user" u on u.id = t.user_id
      left join chat_profiles p on p.user_id = t.user_id
      where t.conversation_id = ${id} and t.user_id <> ${user.id}
        and t.updated_at > now() - interval '4 seconds'`;

    return ok({
      conversation: {
        id: conversation.id,
        user: {
          id: conversation.other_id,
          online: conversation.visible && !!chatLive()?.online(conversation.other_id),
          lastSeen: conversation.visible ? conversation.last_seen_at : null,
          username: conversation.other_username,
          name: conversation.other_name,
          image: conversation.other_image,
        },
      },
      messages: rows.map((row) => serializeMessage(row, row.reactions)).reverse(),
      // Advance only through messages returned by this query, preserving microseconds.
      cursor: rows[0]?.cursor ?? afterRaw,
      peerReadAt: conversation.peer_read_at,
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
        select id from chat_visible_messages
        where id = ${input.replyToId} and conversation_id = ${id} and deleted_at is null
          and not exists (select 1 from chat_hidden where user_id = ${user.id} and message_id = ${input.replyToId})`;
      if (!reply) return fail("Reply unavailable", 404);
    }

    const row = await sql.begin(async (tx) => {
      const [inserted] = await tx`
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
      const [result] = await tx`
        select m.id, m.conversation_id as "conversationId", m.user_id as "userId",
          coalesce(author.display_name, u.name) as "userName", u.image as "userImage",
          m.content, m.reply_to_id as "replyToId",
          m.attachment_file_id as "attachmentFileId", m.attachment_name as "attachmentName",
          m.attachment_mime as "attachmentMime", m.attachment_size as "attachmentSize",
          m.created_at as "createdAt"
        from chat_visible_messages m join "user" u on u.id = m.user_id
        left join chat_profiles author on author.user_id = m.user_id
        where m.id = ${inserted.id}`;
      if (!result) throw new Error("Missing message author");
      return result;
    });
    await changed(id, "message", [user.id, conversation.other_id]);
    if (process.env.GROOVE_FCM_PROJECT) after(() => pushChat(conversation.other_id, id));
    return ok({ message: serializeMessage(row, []) }, 201);
  });
}
