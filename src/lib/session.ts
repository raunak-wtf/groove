import type { NextRequest } from "next/server";
import { auth, isAdmin, isEditor, isSuperAdmin, isUserViewer, isViewer, type Session } from "@/lib/auth";

// Let Better Auth validate revocation before accessing private account data.
export async function getApiSession(req: NextRequest): Promise<Session | null> {
  if (req.headers.has("cookie") && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.headers.get("origin");
    const trusted = [
      process.env.BETTER_AUTH_URL,
      process.env.NEXT_PUBLIC_APP_URL,
      ...(process.env.APP_ORIGINS ?? "").split(","),
    ];
    if (
      req.headers.get("sec-fetch-site") === "cross-site" ||
      (origin && origin !== req.nextUrl.origin && !trusted.includes(origin))
    )
      throw new ApiError("Untrusted origin", 403);
  }
  return auth.api.getSession({ headers: req.headers });
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Throws 401 unless a user is signed in. */
export async function requireUser(req: NextRequest): Promise<Session> {
  const session = await getApiSession(req);
  if (!session?.user) throw new ApiError("Sign in required", 401);
  return session;
}

/** Throws 403 unless the user can EDIT content (Manager+). */
export async function requireContentEditor(req: NextRequest): Promise<Session> {
  const session = await requireUser(req);
  if (!isEditor(session.user)) throw new ApiError("Editor access required", 403);
  return session;
}

/** Throws 403 unless the user can VIEW admin data (Moderator+). */
export async function requireContentViewer(req: NextRequest): Promise<Session> {
  const session = await requireUser(req);
  if (!isViewer(session.user)) throw new ApiError("Moderator access required", 403);
  return session;
}

/** Throws 403 unless the user can VIEW users (Manager+, not Moderator). */
export async function requireUserViewer(req: NextRequest): Promise<Session> {
  const session = await requireUser(req);
  if (!isUserViewer(session.user)) throw new ApiError("Manager access required", 403);
  return session;
}

/** Throws 403 unless the user is an admin or super admin. */
export async function requireAdmin(req: NextRequest): Promise<Session> {
  const session = await requireUser(req);
  if (!isAdmin(session.user)) throw new ApiError("Admin access required", 403);
  return session;
}

/** Throws 403 unless the user is THE super admin. */
export async function requireSuperAdmin(req: NextRequest): Promise<Session> {
  const session = await requireUser(req);
  if (!isSuperAdmin(session.user)) throw new ApiError("Super admin access required", 403);
  return session;
}
