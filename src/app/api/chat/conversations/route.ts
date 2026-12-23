import { chatLive } from "@/lib/chat-live";
import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { normalizeChatUsername, serializeMessage } from "@/lib/chat";

const sql = db.$client;

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const rows = await sql`
      select c.id, cp.last_seen_at,
      (other.deleted_at is null and me.deleted_at is null and
       exists(select 1 from chat_visible_messages m where m.conversation_id=c.id and m.user_id=me.user_id and m.deleted_at is null) and
       exists(select 1 from chat_visible_messages m where m.conversation_id=c.id and m.user_id=other.user_id and m.deleted_at is null)) as visible, c.updated_at,
        other.user_id as other_id, coalesce(cp.display_name, u.name) as other_name, u.image as other_image,
        cp.username as other_username,
        lm.id as last_id, lm.user_id as last_user_id, case when lm.expires_at is null then lm.content else 'Disappearing message' end as last_content, lm.expires_at,
        lm.attachment_file_id as last_attachment_file_id, lm.attachment_name as last_attachment_name,
        lm.attachment_mime as last_attachment_mime, lm.attachment_size as last_attachment_size,
        lm.created_at as last_created_at,
        (
          select count(*)::int from chat_visible_messages unread
          where unread.conversation_id = c.id
            and unread.user_id <> ${user.id}
            and unread.created_at > coalesce(me.last_read_at, '-infinity'::timestamptz)
            and unread.deleted_at is null
            and not exists (select 1 from chat_hidden h where h.user_id = me.user_id and h.message_id = unread.id)
        ) as unread
      from chat_conversations c
      join chat_members me on me.conversation_id = c.id and me.user_id = ${user.id}
        and me.deleted_at is null
      join chat_members other on other.conversation_id = c.id and other.user_id <> ${user.id}
      join "user" u on u.id = other.user_id
      left join chat_profiles cp on cp.user_id = other.user_id
      left join lateral (
        select * from chat_visible_messages msg
        where conversation_id = c.id and deleted_at is null
          and not exists (select 1 from chat_hidden h where h.user_id = me.user_id and h.message_id = msg.id)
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
              expiresAt: row.expires_at,
            })
          : null;
        return {
          id: row.id,
          user: {
            id: row.other_id,
            online: row.visible && !!chatLive()?.online(row.other_id),
            username: row.other_username,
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
    if (!body || typeof body !== "object") return fail("Invalid contact");

    const [ownProfile] = await sql`
      select 1 from chat_profiles where user_id = ${user.id}`;
    if (!ownProfile) return fail("Create your chat username first", 403);

    let target: string | null = null;
    if (typeof body.username === "string") {
      const username = normalizeChatUsername(body.username);
      if (!username) return fail("Invalid username");
      const [recipient] = await sql`
        select user_id from chat_profiles where username = ${username}`;
      target = recipient?.user_id ?? null;
    } else if (typeof body.user === "string" && body.user !== user.id) {
      const [recipient] = await sql`
        select user_id from chat_profiles where user_id = ${body.user}`;
      target = recipient?.user_id ?? null;
    }
    if (target === user.id) return fail("Choose another person to message", 400);
    if (!target) return fail("No Groove user with that username", 404);

    const directKey = [user.id, target].sort().join(":");
    let conversationId: string | undefined;
    await sql.begin(async (tx) => {
      const [existing] = await tx`
        select id from chat_conversations where direct_key = ${directKey} for update`;
      if (existing) {
        await tx`update chat_members set deleted_at = null
          where conversation_id = ${existing.id} and user_id = ${user.id} and deleted_at is not null`;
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
