import { after, type NextRequest } from "next/server";
import { handle, fail, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { matchRecordings } from "@/lib/recording-import";
export function POST(req: NextRequest) {
  return handle(async () => {
    await requireUser(req);
    const ids = await req.json().catch(() => null);
    if (
      !Array.isArray(ids) ||
      !ids.length ||
      ids.length > 10 ||
      ids.some((id) => typeof id !== "string" || !/^(yt:)?[\w-]{11}$/.test(id))
    )
      return fail("Invalid recordings");
    after(() => matchRecordings(ids));
    return ok({ accepted: true }, 202);
  });
}
