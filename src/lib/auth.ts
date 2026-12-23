import { configuredOrigins } from "./origins";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { authOptions } from "./auth-options";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer } from "better-auth/plugins";
import { count } from "drizzle-orm";
import { db, schema } from "@/db";

import { notify, sendMail } from "./groove-mail";
import { requireEmailCode } from "./email-challenge";

const options = authOptions();
function emailLink(kind: "reset" | "verify") {
  return ({ user, url }: { user: { email: string }; url: string }) =>
    sendMail(user.email, { kind, url });
}

/**
 * Groove auth.
 *
 * - Email + password (sessions for web via cookies).
 * - Bearer plugin so the Expo app can authenticate with
 *   `Authorization: Bearer <token>` instead of cookies.
 * - The FIRST user that signs up becomes the Super Admin;
 *   everyone after that is a normal user.
 */
export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    onPasswordReset: ({ user }) => notify(user.email, "changed"),
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: options.email ? emailLink("reset") : undefined,
  },
  emailVerification: {
    sendVerificationEmail: options.email ? emailLink("verify") : undefined,
  },
  account: {
    accountLinking: {
      enabled: true,
      disableImplicitLinking: false,
      requireLocalEmailVerified: true,
      updateUserInfoOnLink: false,
      allowDifferentEmails: false,
    },
  },
  socialProviders: {
    google: options.google
      ? {
          clientId: process.env.GOOGLE_CLIENT_ID!.trim(),
          clientSecret: process.env.GOOGLE_CLIENT_SECRET!.trim(),
        }
      : undefined,
  },
  // Protect sign-in routes even on temporary public tunnels.
  rateLimit: {
    customRules: {
      "/sign-up/email": { window: 60, max: 8 },
      "/sign-in/email": { window: 60, max: 10 },
    },
    enabled: true,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh session once per day
  },
  user: {
    async validateUserInfo({ user, source }, ctx) {
      if (
        source.action !== "link-account" ||
        source.oauth?.providerId !== "google"
      )
        return;
      const profile = source.oauth.profile;
      if (!user.emailVerified || !user.email)
        return { error: "account_not_linked" };
      // Google can vouch for Gmail and hosted Workspace addresses. Other
      // mailboxes need a signed-in Groove session before the first link.
      if (
        user.email.toLowerCase().endsWith("@gmail.com") ||
        (typeof profile?.hd === "string" && profile.hd.length > 0)
      )
        return;
      const current = await getSessionFromCtx(ctx);
      if (
        !current?.user.emailVerified ||
        current.user.id !== user.id ||
        current.user.email.toLowerCase() !== user.email.toLowerCase()
      ) {
        return { error: "account_not_linked" };
      }
    },
    deleteUser: {
      enabled: true,
      beforeDelete: async (user) => {
        if (!("role" in user) || user.role === "super_admin")
          throw new APIError("FORBIDDEN", {
            message: "Transfer ownership before deleting this account.",
          });
      },
    },
    additionalFields: {
      role: {
        type: "string",
        defaultValue: "user",
        input: false, // clients can never set their own role
      },
    },
  },
  plugins: [bearer()],
  trustedOrigins: [
    // Expo Go dev server + custom origins via env (native clients send this Origin header)
    "http://localhost:8081",
    "exp://localhost:8081",
    ...configuredOrigins(),
  ],
  hooks: {
    after: createAuthMiddleware(async (ctx) => {
      if (
        ctx.path === "/change-password" &&
        ctx.context.session &&
        ctx.context.returned &&
        !(ctx.context.returned instanceof APIError)
      ) {
        await notify(ctx.context.session.user.email, "changed");
      }
    }),
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session, ctx) => {
          // Better Auth has already validated the password at this point.
          if (ctx?.path !== "/sign-in/email") return;
          const user = await ctx.context.internalAdapter.findUserById(
            session.userId,
          );
          if (!user) throw new APIError("UNAUTHORIZED");
          await requireEmailCode(
            user.email,
            "login",
            ctx.context.secret,
            ctx.headers?.get("x-groove-otp"),
          );
          if (!user.emailVerified)
            await ctx.context.internalAdapter.updateUser(user.id, {
              emailVerified: true,
            });
        },
      },
    },
    user: {
      create: {
        after: async (user) => {
          if (user.emailVerified && options.email)
            await notify(user.email, "welcome", "welcome/" + user.id);
        },
        before: async (newUser, ctx) => {
          const signup = ctx?.path === "/sign-up/email";
          if (signup)
            await requireEmailCode(
              newUser.email,
              "signup",
              ctx.context.secret,
              ctx.headers?.get("x-groove-otp"),
            );
          // First ever user => Super Admin. Everyone else: normal user.
          const [{ total }] = await db
            .select({ total: count() })
            .from(schema.user);
          return {
            data: {
              ...newUser,
              emailVerified: signup || newUser.emailVerified,
              role: total === 0 ? "super_admin" : "user",
            },
          };
        },
      },
    },
  },
});

export type Session = typeof auth.$Infer.Session;

export const ADMIN_ROLES = ["admin", "super_admin"] as const;

/** Roles that can edit content (songs, artists) — Manager and above. */
export const EDITOR_ROLES = ["manager", "admin", "super_admin"] as const;

/** Roles that can view admin data (stats, content) — Moderator and above. */
export const VIEWER_ROLES = [
  "moderator",
  "manager",
  "admin",
  "super_admin",
] as const;

/** Roles that can view the user list — Manager and above (not Moderator). */
export const USER_VIEWER_ROLES = ["manager", "admin", "super_admin"] as const;

/** All assignable roles (Super Admin can set any of these). */
export const ASSIGNABLE_ROLES = [
  "user",
  "moderator",
  "manager",
  "admin",
] as const;

export function isAdmin(user?: { role: string } | null): boolean {
  return !!user && (ADMIN_ROLES as readonly string[]).includes(user.role);
}

export function isSuperAdmin(user?: { role: string } | null): boolean {
  return !!user && user.role === "super_admin";
}

export function isEditor(user?: { role: string } | null): boolean {
  return !!user && (EDITOR_ROLES as readonly string[]).includes(user.role);
}

export function isViewer(user?: { role: string } | null): boolean {
  return !!user && (VIEWER_ROLES as readonly string[]).includes(user.role);
}

export function isUserViewer(user?: { role: string } | null): boolean {
  return !!user && (USER_VIEWER_ROLES as readonly string[]).includes(user.role);
}
