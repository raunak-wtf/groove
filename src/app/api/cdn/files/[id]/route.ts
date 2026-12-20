import type { NextRequest } from "next/server";
import { streamFile } from "@/lib/stream-cache";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const privateMedia = process.env.GROOVE_PRIVATE_MEDIA === "true";
  if (privateMedia) {
    const { getApiSession } = await import("@/lib/session");
    if (!(await getApiSession(req))?.user)
      return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const { id } = await params;
  try {
    const res = await streamFile(id, req.headers.get("range"), req.signal);
    res.headers.set("X-Content-Type-Options", "nosniff");
    res.headers.set("Content-Security-Policy", "default-src 'none'; sandbox");
    if (privateMedia || !res.ok) res.headers.set("Cache-Control", "no-store");
    return res;
  } catch {
    return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
