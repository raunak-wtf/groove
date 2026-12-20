import { db } from "@/db";
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    await db.$client`select public_profile from listener_settings limit 0`;
    return Response.json({ ready: true }, { headers });
  } catch {
    return Response.json({ ready: false }, { status: 503, headers });
  }
}
