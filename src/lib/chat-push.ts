import { GoogleAuth } from "google-auth-library";
import { db } from "@/db";

const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });

export async function pushChat(userId: string, thread: string) {
  const project = process.env.GROOVE_FCM_PROJECT;
  if (!project) return;
  try {
    const devices = await db.$client`
      select d.token, d.session_id from chat_devices d
      join "session" s on d.session_id = s.id
      where s.user_id = ${userId} and s.expires_at > now()
      order by d.updated_at desc limit 10`;
    if (!devices.length) return;
    // Reconcile concurrent sends against the latest unread message. Never
    // select body text, attachment names or reply previews for notifications.
    const [latest] = await db.$client`
      select m.id, count(*) over ()::int as unread,
        (extract(epoch from m.created_at) * 1000000)::bigint::text as stamp,
        coalesce(nullif(trim(p.display_name), ''), u.name) as sender
      from chat_members me
      join chat_visible_messages m on m.conversation_id = me.conversation_id
      join "user" u on u.id = m.user_id
      left join chat_profiles p on p.user_id = m.user_id
      where me.user_id = ${userId} and me.conversation_id = ${thread}
        and not exists (select 1 from chat_hidden h where h.user_id = ${userId} and h.message_id = m.id)
        and m.user_id <> me.user_id and me.deleted_at is null and m.deleted_at is null
        and m.created_at > coalesce(me.last_read_at, '-infinity'::timestamptz)
      order by m.created_at desc, m.id desc limit 1`;
    if (!latest) return;
    const data = {
      kind: "chat", recipient: userId, thread,
      message: latest.id, stamp: latest.stamp,
      sender: String(latest.sender || "someone").slice(0, 64),
      unread: String(Math.min(4, latest.unread)),
    };
    const access = await auth.getAccessToken();
    await Promise.all(devices.map(async ({ token, session_id }) => {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          message: {
            token, data,
            android: { priority: "high", ttl: "300s" },
          },
        }),
      });
      if (res.ok) return;
      const result = await res.json();
      if (result.error?.details?.some((d: { errorCode?: string }) => d.errorCode === "UNREGISTERED")) {
        await db.$client`delete from chat_devices where session_id = ${session_id} and token = ${token}`;
      } else console.warn("Chat push rejected", res.status);
    }));
  } catch {
    console.warn("Chat push unavailable");
  }
}
