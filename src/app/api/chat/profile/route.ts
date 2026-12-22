import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { normalizeChatUsername, parseChatDisplayName, serializeChatProfile } from "@/lib/chat";

const sql = db.$client;

type ProfileRow = {
  username: string;
  display_name: string;
  created_at: Date | string;
  updated_at: Date | string;
};

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const check = req.nextUrl.searchParams.get("check");
    if (check !== null) {
      const handle = normalizeChatUsername(check);
      if (!handle) return ok({ available: false });
      const [taken] = await sql`
        select 1 from chat_profiles where username = ${handle} and user_id <> ${user.id}`;
      return ok({ available: !taken });
    }
    const [profile] = await sql<ProfileRow[]>`
      select username, display_name, created_at, updated_at
      from chat_profiles where user_id = ${user.id}`;
    return ok({ profile: profile ? serializeChatProfile(profile) : null });
  });
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const body = await req.json().catch(() => null);
    const username = normalizeChatUsername(body?.username);
    if (!username) {
      return fail(
        "Use 5–32 characters: letters, numbers and underscores. It must start with a letter.",
      );
    }
    const displayName = parseChatDisplayName(body?.displayName, user.name);
    if (!displayName) return fail("Display name required");

    try {
      const [profile] = await sql<ProfileRow[]>`
        insert into chat_profiles(user_id, username, display_name)
        values(${user.id}, ${username}, ${displayName})
        on conflict(user_id) do update set
          username = excluded.username,
          display_name = excluded.display_name,
          updated_at = now()
        returning username, display_name, created_at, updated_at`;
      return ok({ profile: serializeChatProfile(profile) }, 201);
    } catch (error) {
      if ((error as { code?: string }).code === "23505") {
        return fail("That username is already taken", 409);
      }
      throw error;
    }
  });
}
