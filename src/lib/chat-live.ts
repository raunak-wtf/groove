import { db } from "@/db";

type Change = "message" | "typing" | "read" | "change" | "presence";
export function chatLive() {
  return (
    process as NodeJS.Process & {
      grooveLive?: {
        online(user: string): boolean;
        issue(user: string, callback: typeof presenceChanged): string | null;
        publish(user: string, id: string, kind: Change): void;
      };
    }
  ).grooveLive;
}

export async function changed(
  id: string,
  kind: Change,
  users?: string[],
  exclude?: string,
) {
  const live = chatLive();
  if (!live) return;
  try {
    const targets =
      users ??
      (
        await db.$client`
      select user_id from chat_members where conversation_id = ${id} and deleted_at is null
    `
      ).map((row) => row.user_id);
    for (const target of targets)
      if (target !== exclude) live.publish(target, id, kind);
  } catch {
    console.warn("Chat notification failed after commit");
  }
}

// Presence is only visible to people who have exchanged messages in both directions.
export async function presenceChanged(user: string, online: boolean) {
  try {
    if (!online)
      await db.$client`update chat_profiles set last_seen_at = now() where user_id = ${user}`;
    const live = chatLive();
    if (!live) return;
    const peers = await db.$client`
      select peer.user_id, me.conversation_id from chat_members me
      join chat_members peer on peer.conversation_id = me.conversation_id and peer.user_id <> me.user_id
      join chat_conversations c on c.id = me.conversation_id and not c.is_group
      where me.user_id = ${user} and me.deleted_at is null and peer.deleted_at is null
        and exists(select 1 from chat_visible_messages m where m.conversation_id=c.id and m.user_id=me.user_id and m.deleted_at is null)
        and exists(select 1 from chat_visible_messages m where m.conversation_id=c.id and m.user_id=peer.user_id and m.deleted_at is null)`;
    for (const peer of peers)
      live.publish(peer.user_id, peer.conversation_id, "presence");
  } catch {
    console.warn("Could not update chat presence");
  }
}
