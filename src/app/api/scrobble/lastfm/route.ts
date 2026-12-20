import type { NextRequest } from "next/server";
import { handle, ok, fail } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { lastfmAuthUrl, lastfmConfigured } from "@/lib/scrobble";

export function GET(req: NextRequest) {
  return handle(async () => {
    await requireUser(req);
    if (!lastfmConfigured()) return ok({ configured: false });
    const base = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
    const callback = new URL("/api/scrobble/lastfm/callback", base).toString();
    try {
      const url = await lastfmAuthUrl(callback);
      if (!url) return fail("Last.fm is unavailable right now", 503);
      return ok({ configured: true, url });
    } catch {
      return fail("Last.fm is unavailable right now", 503);
    }
  });
}
