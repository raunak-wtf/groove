import type { NextRequest } from "next/server";
import { db } from "@/db";
import { handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const rows = await db.$client`
      select u.id, u.name, u.image,
        (f.target_id is not null) as following,
        l.bio
      from listener_settings l
      join "user" u on u.id = l.user_id
      left join listener_follows f on f.target_id = u.id and f.user_id = ${user.id}
      where l.public_profile and u.id <> ${user.id}
      order by following desc, u.name asc
      limit 200`;
    return ok({
      contacts: rows.map((row) => ({
        id: row.id,
        name: row.name,
        image: row.image,
        following: row.following,
        bio: row.bio,
      })),
    });
  });
}
