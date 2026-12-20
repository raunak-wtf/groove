import type { NextRequest } from "next/server";
import { auth } from "@/lib/auth";

export async function GET(req: NextRequest) {
  return auth.handler(req);
}

export async function POST(req: NextRequest) {
  if (req.nextUrl.pathname.replace(/\/+$/, "").endsWith("/delete-user")) {
    const body = await req
      .clone()
      .json()
      .catch(() => null);
    if (typeof body?.password !== "string" || !body.password)
      return Response.json({ message: "Confirm your password" }, { status: 400 });
  }
  return auth.handler(req);
}
