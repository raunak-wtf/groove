import { after, type NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { changed } from "@/lib/chat-live";
import { pushChat } from "@/lib/chat-push";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const privatePrefix = "GroovePrivate1.";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    const { action, ids, target, content } =
      (await req.json().catch(() => null)) ?? {};
    if (
      !uuid.test(id) ||
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 50 ||
      !ids.every((x) => typeof x === "string" && uuid.test(x)) ||
      new Set(ids).size !== ids.length ||
      ![
        "edit",
        "forward",
        "hide",
        "delete",
        "save",
        "unsave",
        "pin",
        "unpin",
      ].includes(action)
    )
      return fail("Invalid selection");
    if (
      action === "edit" &&
      (ids.length !== 1 ||
        typeof content !== "string" ||
        !content.trim() ||
        content.length > 4000 ||
        content.trim().startsWith(privatePrefix))
    )
      return fail("Enter a valid message");
    if (
      action === "forward" &&
      (typeof target !== "string" || !uuid.test(target) || target === id)
    )
      return fail("Choose another chat");

    const result = await db.$client.begin(async (tx) => {
      const rows = await tx`
        select m.id, m.user_id, m.expires_at, starts_with(m.content, ${privatePrefix}) as encrypted
        from chat_visible_messages m
        join chat_conversations c on c.id = m.conversation_id and not c.is_group
        join chat_members me on me.conversation_id = c.id and me.user_id = ${user.id}
        where c.id = ${id} and me.deleted_at is null and m.deleted_at is null
          and m.id in ${tx(ids)}
          and not exists (select 1 from chat_hidden h where h.user_id = me.user_id and h.message_id = m.id)
        order by m.id for update of m`;
      if (rows.length !== ids.length) return null;
      if (!["delete", "hide"].includes(action) && rows.some(m => m.expires_at)) return null;
      if (
        ["edit", "delete"].includes(action) &&
        rows.some((m) => m.user_id !== user.id)
      )
        return null;
      if (["edit", "forward"].includes(action) && rows.some((m) => m.encrypted))
        return null;
      if (action === "save") {
        await tx`insert into chat_saved(user_id,message_id)
          select ${user.id},id from chat_visible_messages where id in ${tx(ids)} on conflict do nothing`;
      } else if (action === "unsave") {
        await tx`delete from chat_saved where user_id = ${user.id} and message_id in ${tx(ids)}`;
      } else if (action === "pin" || action === "unpin") {
        await tx`update chat_messages set pinned_at = case when ${action === "pin"} then now() else null end
          where id in ${tx(ids)}`;
      } else if (action === "hide") {
        await tx`insert into chat_hidden(user_id,message_id)
          select ${user.id},id from chat_visible_messages where id in ${tx(ids)} on conflict do nothing`;
      } else if (action === "delete") {
        await tx`update chat_messages set deleted_at = now() where id in ${tx(ids)}`;
      } else if (action === "edit") {
        await tx`update chat_messages set content = ${content.trim()}, edited_at = now() where id = ${ids[0]}`;
      } else {
        const [peer] = await tx`
          select other.user_id from chat_conversations c
          join chat_members me on me.conversation_id = c.id and me.user_id = ${user.id}
          join chat_members other on other.conversation_id = c.id and other.user_id <> me.user_id
          where c.id = ${target} and not c.is_group and me.deleted_at is null
            and not exists (select 1 from chat_visible_messages m where m.conversation_id = c.id
              and starts_with(m.content, ${privatePrefix})) for update of c`;
        if (!peer) return null;
        await tx`
          insert into chat_messages(conversation_id,user_id,content,attachment_file_id,
            attachment_name,attachment_mime,attachment_size,forwarded,created_at)
          select ${target},${user.id},content,attachment_file_id,attachment_name,
            attachment_mime,attachment_size,true,
            statement_timestamp() + row_number() over(order by created_at,id) * interval '1 microsecond'
          from chat_visible_messages where id in ${tx(ids)}`;
        await tx`update chat_members set deleted_at = null where conversation_id = ${target}`;
        await tx`update chat_conversations set updated_at = now() where id = ${target}`;
        return { peer: String(peer.user_id) };
      }
      return { peer: null };
    });
    if (!result)
      return fail(
        "Selection unavailable or action not allowed in this chat",
        403,
      );
    if (result.peer) {
      const peer = result.peer;
      await changed(target, "message", [user.id, peer]);
      if (process.env.GROOVE_FCM_PROJECT) after(() => pushChat(peer, target));
    } else
      await changed(
        id,
        "change",
        ["hide", "save", "unsave"].includes(action) ? [user.id] : undefined,
      );
    return ok({ count: ids.length });
  });
}
