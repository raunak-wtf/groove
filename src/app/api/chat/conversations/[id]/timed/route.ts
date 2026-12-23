import { after, type NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { changed } from "@/lib/chat-live";
import { pushChat } from "@/lib/chat-push";
import { wakeChatTimer } from "@/lib/chat-timer";

const sql = db.$client;
type Context = { params: Promise<{ id: string }> };
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function GET(req: NextRequest, { params }: Context) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    if (!uuid.test(id)) return fail("Invalid conversation");
    const messages = await sql`
      select q.id, q.user_id as "userId", q.conversation_id as "conversationId",
        q.content, to_char(q.send_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt", q.lifetime
      from chat_scheduled q join chat_members me using (conversation_id,user_id)
      where q.user_id=${user.id} and q.conversation_id=${id} and me.deleted_at is null
      order by q.send_at, q.id`;
    return ok({ messages });
  });
}

export function DELETE(req: NextRequest, { params }: Context) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    const message = req.nextUrl.searchParams.get("message");
    if (!uuid.test(id) || !message || !uuid.test(message))
      return fail("Invalid selection");
    const rows = await sql`delete from chat_scheduled where id=${message}
      and conversation_id=${id} and user_id=${user.id} returning id`;
    if (!rows.length) return fail("Message already sent or cancelled", 409);
    return ok({ cancelled: true });
  });
}

export function POST(req: NextRequest, { params }: Context) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const { id } = await params;
    const {
      content,
      sendAt = null,
      lifetime = 0,
    } = (await req.json().catch(() => null)) ?? {};
    if (
      !uuid.test(id) ||
      typeof content !== "string" ||
      !content.trim() ||
      content.length > 4000 ||
      ![0, 60, 3600, 86400, 604800].includes(lifetime)
    )
      return fail("Invalid timed message");
    if (
      sendAt !== null &&
      (!Number.isSafeInteger(sendAt) ||
        sendAt < Date.now() + 5000 ||
        sendAt > Date.now() + 365 * 86400000)
    )
      return fail("Choose a future time within one year");
    if (sendAt === null && !lifetime) return fail("Choose a time or expiry");
    const result = await sql.begin(async (tx) => {
      const [peer] = await tx`
        select other.user_id from chat_conversations c
        join chat_members me on me.conversation_id=c.id and me.user_id=${user.id}
        join chat_members other on other.conversation_id=c.id and other.user_id<>me.user_id
        where c.id=${id} and not c.is_group and me.deleted_at is null for update of c`;
      if (!peer) return null;
      if (sendAt !== null) {
        const [row] = await tx`
          insert into chat_scheduled(conversation_id,user_id,content,send_at,lifetime)
          select ${id},${user.id},${content.trim()},${new Date(sendAt).toISOString()}::timestamptz,${lifetime}
          where (select count(*) from chat_scheduled where conversation_id=${id} and user_id=${user.id})<50
          returning id`;
        if (!row) return { full: true };
      } else {
        await tx`
          insert into chat_messages(conversation_id,user_id,content,created_at,expires_at)
          values (${id},${user.id},${content.trim()},statement_timestamp(),
            statement_timestamp()+${lifetime}::integer*interval '1 second')`;
        await tx`update chat_members set deleted_at=null where conversation_id=${id}`;
        await tx`update chat_conversations set updated_at=statement_timestamp() where id=${id}`;
      }
      await tx`delete from chat_typing where user_id=${user.id} and conversation_id=${id}`;
      return { peer: String(peer.user_id) };
    });
    if (!result) return fail("Chat unavailable", 404);
    if (!result.peer) return fail("Up to 50 pending messages per chat", 409);
    wakeChatTimer();
    if (sendAt === null) {
      const peer = result.peer;
      await changed(id, "message", [user.id, peer]);
      if (process.env.GROOVE_FCM_PROJECT) after(() => pushChat(peer, id));
    }
    return ok({ scheduled: sendAt !== null }, 201);
  });
}
