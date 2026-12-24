import { NextResponse } from "next/server";
import { ApiError } from "@/lib/session";

export function ok<T>(data: T, status = 200) {
  return NextResponse.json(data, { status, headers: {"Cache-Control":"private, no-store"} });
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

/** Wrap a route handler with uniform error handling. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError) return fail(err.message, err.status);
    // Database exceptions can include SQL parameters and private user data.
    console.error("[api]", process.env.NODE_ENV === "production" ? (err instanceof Error ? err.name : "Unknown error") : err);
    return fail("The request could not be completed. Please retry.", 500);
  }
}

export function clampInt(v: string | null, min: number, max: number, dflt: number) {
  const n = parseInt(v ?? "", 10);
  if (Number.isNaN(n)) return dflt;
  return Math.max(min, Math.min(max, n));
}
