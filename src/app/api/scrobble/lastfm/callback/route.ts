import { NextResponse, type NextRequest } from "next/server";
import { requireUser } from "@/lib/session";
import { db } from "@/db";
import { lastfmExchangeToken } from "@/lib/scrobble";

export async function GET(req: NextRequest) {
  const target = (status: "connected" | "error") =>
    NextResponse.redirect(new URL(`/settings?lastfm=${status}`, req.nextUrl.origin));
  try {
    const { user } = await requireUser(req);
    const token = req.nextUrl.searchParams.get("token") ?? "";
    const session = await lastfmExchangeToken(token);
    if (!session) return target("error");
    await db.$client`insert into listener_settings(user_id, lastfm_session_key, lastfm_user, lastfm_enabled)
      values (${user.id}, ${session.key}, ${session.name}, true)
      on conflict(user_id) do update set lastfm_session_key=excluded.lastfm_session_key,
      lastfm_user=excluded.lastfm_user, lastfm_enabled=true, updated_at=now()`;
    return target("connected");
  } catch {
    return target("error");
  }
}
