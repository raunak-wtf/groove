import type { NextRequest } from "next/server";
import { db } from "@/db";
import { handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const raw = (req.nextUrl.searchParams.get("q") ?? "")
      .trim()
      .replace(/^@+/, "")
      .toLowerCase();
    const term = /^[a-z0-9_]{1,32}$/.test(raw) ? raw : "";
    const rows = await db.$client`
      select p.user_id as id, p.username, p.display_name as name, u.image
      from chat_profiles p
      join "user" u on u.id = p.user_id
      where p.user_id <> ${user.id}
        and (
          ${term} = '' or
          p.username like ${term + "%"} or
          lower(p.display_name) like ${"%" + term + "%"}
        )
      order by (p.username = ${term}) desc, p.username asc
      limit 50`;
    return ok({
      contacts: rows.map((row) => ({
        id: row.id,
        username: row.username,
        name: row.name,
        image: row.image,
      })),
    });
  });
}
