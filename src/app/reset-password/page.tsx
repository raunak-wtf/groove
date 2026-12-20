"use client";
import Link from "next/link";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
export default function ResetPassword() {
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false);
  return (
    <main className="mx-auto max-w-md px-6 py-24">
      <form
        className="surface space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const token = new URLSearchParams(location.search).get("token");
          if (!token) {
            setMessage("Request a fresh reset link from the sign-in page.");
            return;
          }
          const newPassword = String(new FormData(e.currentTarget).get("password"));
          setBusy(true);
          try {
            const result = await authClient.resetPassword({ newPassword, token });
            if (result.error) {
              setMessage("Couldn’t reset the password. Request a new link and try again.");
              return;
            }
            history.replaceState(null, "", "/reset-password");
            setDone(true);
            setMessage("Password updated. Sign in with your new password.");
          } catch {
            setMessage("Connection failed. Please try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <h1 className="title">Reset password</h1>
        {!done && (
          <>
            <label>
              New password
              <input
                className="field mt-2"
                name="password"
                autoComplete="new-password"
                type="password"
                minLength={8}
                maxLength={128}
                required
              />
            </label>
            <button className="chip primary" disabled={busy}>
              Save password
            </button>
          </>
        )}
        <p role="status">{message}</p>
        <Link className="chip" href="/login">
          Back to sign in
        </Link>
      </form>
    </main>
  );
}
