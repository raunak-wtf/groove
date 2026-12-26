import type { NextRequest } from "next/server";
import { handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { getUserWithProfile } from "@/lib/taste";
import { tasteData } from "@/lib/taste-data";
import { rankTaste } from "@/lib/taste-rank";
import { searchAll } from "@/lib/queries";

/** Search songs & artists. ?q= */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const session = await requireUser(req);
    const q = (new URL(req.url).searchParams.get("q") ?? "")
      .trim()
      .slice(0, 160);
    if (!q) return ok({ songs: [], artists: [] });
    const uid = session.user.id;
    const [result, context] = await Promise.all([
      searchAll(q, uid),
      Promise.all([
        getUserWithProfile(uid),
        tasteData(uid, req.nextUrl.searchParams),
      ]).catch(() => null),
    ]);
    if (context)
      result.songs = rankTaste(
        result.songs,
        context[0].profile,
        context[1],
        "search",
        25,
        undefined,
        undefined,
        q,
      );
    else result.songs = result.songs.slice(0, 25);
    return ok(result);
  });
}
