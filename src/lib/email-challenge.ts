import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { APIError } from "better-auth/api";
import { db } from "@/db";
import { sendMail } from "./groove-mail";

const sql = db.$client;
export async function requireEmailCode(
  email: string,
  kind: "login" | "signup",
  secret: string,
  code?: string | null,
) {
  const fail = (reason: string, message: string): never => {
    throw new APIError("FORBIDDEN", { code: reason, message });
  };
  if (!process.env.RESEND_API_KEY?.trim())
    fail(
      "MAIL_DISABLED",
      "Email sign-in is temporarily unavailable. Try Google.",
    );
  const digest = (value: string) =>
    createHmac("sha256", secret).update(value).digest("hex");
  const id = "groove-otp-" + digest(kind + ":" + email.toLowerCase());
  if (!code) {
    const pin = randomInt(1_000_000).toString().padStart(6, "0");
    const value = digest(id + ":" + pin) + ":0";
    // A single primary key enforces the resend interval across server replicas.
    const rows =
      await sql`insert into verification (id, identifier, value, expires_at)
      values (${id}, ${id}, ${value}, now() + interval '5 minutes')
      on conflict (id) do update set value=excluded.value, expires_at=excluded.expires_at, updated_at=now()
      where verification.updated_at <= now() - interval '60 seconds' returning id`;
    if (rows.length) {
      try {
        await sendMail(email, { kind, code: pin });
      } catch {
        await sql`delete from verification where id=${id} and value=${value}`;
        fail("MAIL_FAILED", "Couldn’t send the code. Please try again later.");
      }
    }
    fail("OTP_REQUIRED", "Enter the latest six-digit code sent to your email.");
  }
  // Commit failed attempts before throwing. Concurrent submissions can succeed only once.
  const valid = await sql.begin(async (tx) => {
    const [row] =
      await tx`select value from verification where id=${id} and expires_at>now() for update`;
    if (!row) return false;
    const [mac, count] = row.value.split(":");
    if (Number(count) >= 5) return false;
    if (
      /^\d{6}$/.test(code!) &&
      timingSafeEqual(Buffer.from(mac), Buffer.from(digest(id + ":" + code)))
    ) {
      await tx`delete from verification where id=${id}`;
      return true;
    }
    await tx`update verification set value=${mac + ":" + (Number(count) + 1)} where id=${id}`;
    return false;
  });
  if (!valid)
    fail(
      "INVALID_OTP",
      "Incorrect or expired code. Try again or request a new code.",
    );
}
