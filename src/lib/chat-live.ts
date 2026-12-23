import { db } from "@/db";

type Change = "message" | "typing" | "read" | "change";
export function chatLive() {
  return (process as NodeJS.Process & {
    grooveLive?: {
      issue(user: string): string | null;
      publish(user: string, id: string, kind: Change): void;
    };
  }).grooveLive;
}

export async function changed(id: string, kind: Change, users?: string[], exclude?: string) {
  const live = chatLive();
  if (!live) return;
  try {
    const targets = users ?? (await db.$client`
      select user_id from chat_members where conversation_id = ${id} and deleted_at is null
    `).map(row => row.user_id);
    for (const target of targets) if (target !== exclude) live.publish(target, id, kind);
  } catch {
    console.warn("Chat notification failed after commit");
  }
}
