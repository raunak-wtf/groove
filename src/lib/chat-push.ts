import { GoogleAuth } from "google-auth-library";
import { db } from "@/db";

const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/firebase.messaging"] });

export async function pushChat(userId: string) {
  const project = process.env.GROOVE_FCM_PROJECT;
  if (!project) return;
  try {
    const devices = await db.$client`
      select d.token, d.session_id from chat_devices d
      join "session" s on d.session_id = s.id
      where s.user_id = ${userId} and s.expires_at > now()
      order by d.updated_at desc limit 10`;
    if (!devices.length) return;
    const access = await auth.getAccessToken();
    await Promise.all(devices.map(async ({ token, session_id }) => {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`, {
        method: "POST",
        headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(6000),
        body: JSON.stringify({
          message: {
            token, data: { kind: "chat", recipient: userId },
            android: { priority: "high", ttl: "300s", collapse_key: "chat" },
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
