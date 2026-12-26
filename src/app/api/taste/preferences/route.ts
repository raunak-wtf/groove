import type { NextRequest } from "next/server";
import { db } from "@/db";
import { requireUser } from "@/lib/session";
import { fail, handle, ok } from "@/lib/api";
const sql = db.$client;
export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const [row] =
      await sql`select genres from taste_preferences where user_id=${user.id}`;
    return ok({ genres: row?.genres ?? [] });
  });
}
export function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const body = await req.json().catch(() => null);
    if (
      !Array.isArray(body?.genres) ||
      body.genres.length > 5 ||
      body.genres.some(
        (s: unknown) => typeof s !== "string" || !s.trim() || s.length > 40,
      )
    )
      return fail("Choose up to five genres, each under 41 characters");
    const genres = Array.from(
      new Set<string>(body.genres.map((s: string) => s.trim().toLowerCase())),
    );
    await sql`insert into taste_preferences(user_id,genres) values(${user.id},${genres}::text[]) on conflict(user_id) do update set genres=excluded.genres`;
    return ok({ genres });
  });
}
