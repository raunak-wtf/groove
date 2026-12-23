import { db } from "@/db";
import { changed } from "@/lib/chat-live";
import { pushChat } from "@/lib/chat-push";

const sql = db.$client;
type TimerProcess = NodeJS.Process & { wakeChatTimer?: () => void };

export function wakeChatTimer() {
  (process as TimerProcess).wakeChatTimer?.();
}

// Claim and insert in the same transaction. A crash before commit leaves
// the pending row intact. Concurrent workers skip each other's claimed rows.
export async function drainTimers() {
  const batch = await sql.begin(async (tx) => {
    const expired = await tx`
      delete from chat_messages where id in (
        select id from chat_messages where expires_at <= statement_timestamp()
        order by expires_at limit 100 for update skip locked
      ) returning conversation_id`;
    const due = await tx`
      select q.* from chat_scheduled q join chat_conversations c on c.id=q.conversation_id
      where send_at <= statement_timestamp()
      order by send_at,q.id limit 50 for update of c,q skip locked`;
    const sent = new Map<string, Set<string>>();
    for (const item of due) {
      const thread = item.conversation_id;
      const [peer] = await tx`
        select other.user_id from chat_conversations c
        join chat_members me on me.conversation_id=c.id and me.user_id=${item.user_id}
        join chat_members other on other.conversation_id=c.id and other.user_id<>me.user_id
        where c.id=${thread} and not c.is_group and me.deleted_at is null
        for update of c`;
      await tx`delete from chat_scheduled where id=${item.id}`;
      if (!peer) continue;
      await tx`
        insert into chat_messages(id,conversation_id,user_id,content,created_at,expires_at)
        values(${item.id},${thread},${item.user_id},${item.content},statement_timestamp(),
          statement_timestamp()+nullif(${item.lifetime}::integer,0)*interval '1 second')`;
      await tx`update chat_members set deleted_at=null where conversation_id=${thread}`;
      await tx`update chat_conversations set updated_at=statement_timestamp() where id=${thread}`;
      if (!sent.has(thread)) sent.set(thread, new Set());
      sent.get(thread)!.add(peer.user_id);
    }
    return { expired, sent };
  });
  const threads = new Set([
    ...batch.expired.map((row) => String(row.conversation_id)),
    ...batch.sent.keys(),
  ]);
  await Promise.all([...threads].map((id) => changed(id, "change")));
  for (const [thread, peers] of batch.sent)
    for (const peer of peers) void pushChat(peer, thread);
}

// Wake immediately on new work. Check for work from another process at least
// once per minute without a constant short poll on the pooled database.
export function startChatWorker() {
  const host = process as TimerProcess;
  if (host.wakeChatTimer) return;
  let timer: NodeJS.Timeout;
  let stopped = false;
  let running = false;
  let dirty = false;
  function schedule(ms: number) {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(tick, ms);
    timer.unref();
  }
  async function tick() {
    running = true;
    dirty = false;
    let wait = 15000;
    try {
      const [next] = await sql`
        select extract(epoch from (least(
          (select min(send_at) from chat_scheduled),
          (select min(expires_at) from chat_messages)
        ) - statement_timestamp()))*1000 as delay`;
      const delay = Number(next.delay ?? 60000);
      if (delay <= 0) {
        await drainTimers();
        wait = 50;
      } else wait = Math.min(60000, Math.ceil(delay));
    } catch {
      console.warn("Groove chat timer unavailable. Retrying.");
    } finally {
      running = false;
      schedule(dirty ? 0 : wait);
    }
  }
  host.wakeChatTimer = () => {
    if (running) dirty = true;
    else schedule(0);
  };
  schedule(0);
  return () => {
    stopped = true;
    clearTimeout(timer);
    delete host.wakeChatTimer;
  };
}
