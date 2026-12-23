import type { NextRequest } from "next/server";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { chatLive, presenceChanged } from "@/lib/chat-live";

export async function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const ticket = chatLive()?.issue(user.id, presenceChanged);
    return ticket ? ok({ ticket }) : fail("Use polling", 503);
  });
}
