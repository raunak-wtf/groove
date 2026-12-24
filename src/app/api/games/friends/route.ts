import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { chatLive } from "@/lib/chat-live";
import { GamePresence } from "@/lib/game-presence";
import { requireUser } from "@/lib/session";

const presence = new GamePresence();

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    // Match the chat service's mutual conversation rule. Never return join codes.
    const peers = await db.$client`
      select c.id, peer.user_id, coalesce(p.display_name, u.name) as name
      from chat_members me
      join chat_conversations c on c.id=me.conversation_id and not c.is_group
      join chat_members peer on peer.conversation_id=c.id and peer.user_id<>me.user_id
      join "user" u on u.id=peer.user_id
      left join chat_profiles p on p.user_id=peer.user_id
      where me.user_id=${user.id} and me.deleted_at is null and peer.deleted_at is null
        and exists(select 1 from chat_visible_messages m where m.conversation_id=c.id and m.user_id=me.user_id and m.deleted_at is null)
        and exists(select 1 from chat_visible_messages m where m.conversation_id=c.id and m.user_id=peer.user_id and m.deleted_at is null)
      order by c.updated_at desc limit 100`;
    const live = chatLive();
    return ok({ friends: peers.map(row => {
      const game = presence.get(row.user_id);
      return { conversation: row.id, name: row.name, online: !!game || !!live?.online(row.user_id), game };
    }) });
  });
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const body = await req.json().catch(() => null);
    if (typeof body?.session !== "string" || !/^[a-f0-9-]{36}$/.test(body.session) ||
        (body.game !== null && (typeof body.game !== "string" || body.game.length > 64 ||
          !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(body.game)))) return fail("Invalid activity");
    presence.update(user.id, body.session, body.game);
    return ok({ updated: true });
  });
}
