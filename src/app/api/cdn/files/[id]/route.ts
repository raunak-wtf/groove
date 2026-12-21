import type { NextRequest } from "next/server";
import { mediaResponse } from "@/lib/media-response";

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const privateMedia = process.env.GROOVE_PRIVATE_MEDIA === "true";
  if (privateMedia) {
    const { getApiSession } = await import("@/lib/session");
    if (!(await getApiSession(req))?.user)
      return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  const { id } = await params;
  try {
    return await mediaResponse(
      id, req.headers.get("range"), req.nextUrl.searchParams.get("grooveOffset"), req.signal, privateMedia,
    );
  } catch {
    return new Response(null, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}
