"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Eye, EyeOff, Music4 } from "lucide-react";
import { authClient, useSession } from "@/lib/auth-client";
import { LegalLinks } from "./legal-links";
import { Spinner } from "./skeletons";

function destination() {
  const next = new URLSearchParams(location.search).get("next") || "";
  return /^\/(?:(?:jam|blend)\?code=[a-zA-Z0-9-]+|collection\/[a-f0-9-]+)$/.test(
    next,
  )
    ? next
    : "/home";
}

export function AuthScreen({ signup = false }: { signup?: boolean }) {
  const router = useRouter();
  const { data: session } = useSession();
  const [options, setOptions] = useState({ email: false, google: false });
  const [busy, setBusy] = useState<"google" | "email" | "reset" | null>(null);
  const [resumeGoogle, setResumeGoogle] = useState(false);
  const [challenge, setChallenge] = useState(false);
  const [code, setCode] = useState("");
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!seconds) return;
    const id = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(id);
  }, [seconds]);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [suffix, setSuffix] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");

  useEffect(() => {
    if (session && !resumeGoogle) router.replace(destination());
  }, [session, router, resumeGoogle]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/auth-options", { signal: controller.signal, cache: "no-store" })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(setOptions)
      .catch(() => {});
    const next = destination();
    if (next !== "/home") setSuffix("?next=" + encodeURIComponent(next));
    const reason = new URLSearchParams(location.search).get("error");
    if (reason === "account_not_linked" && !signup) {
      setResumeGoogle(true);
    } else if (reason) {
      setError(
        "Google sign-in wasn’t completed. Try again or use your password.",
      );
    }
    function restore() {
      setBusy(null);
    }
    window.addEventListener("pageshow", restore);
    return () => {
      controller.abort();
      window.removeEventListener("pageshow", restore);
    };
  }, []);

  async function run(kind: "google" | "email" | "reset", resend = false) {
    if (busy) return;
    setBusy(kind);
    setError("");
    setNotice("");
    try {
      if (kind === "google") {
        const result = await authClient.signIn.social({
          provider: "google",
          callbackURL: destination(),
          errorCallbackURL: "/login" + suffix,
        });
        if (result.error)
          setError("Couldn’t start Google sign-in. Try again or use email.");
      } else if (kind === "reset") {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
          setError("Enter your email address first.");
          return;
        }
        const r = await authClient.requestPasswordReset({
          email: email.trim(),
          redirectTo: "/reset-password",
        });
        if (r.error) setError("Couldn’t request a reset. Try again later.");
        else
          setNotice(
            "If this account exists, check your inbox for a reset link.",
          );
      } else {
        const credentials = { email: email.trim(), password };
        const fetchOptions =
          challenge && !resend ? { headers: { "X-Groove-OTP": code } } : {};
        if (signup && !name.trim()) {
          setError("Enter a display name.");
          return;
        }
        const result = signup
          ? await authClient.signUp.email(
              { ...credentials, name: name.trim() },
              fetchOptions,
            )
          : await authClient.signIn.email(
              { ...credentials, rememberMe: true },
              fetchOptions,
            );
        if (result.error) {
          if (result.error.code === "OTP_REQUIRED") {
            setChallenge(true);
            setSeconds(60);
            setCode("");
            return;
          }
          setError(result.error.message || "Check your details and try again.");
          return;
        }
        if (resumeGoogle) {
          const link = await authClient
            .linkSocial({
              provider: "google",
              callbackURL: destination(),
              errorCallbackURL: "/settings?link=failed",
              loginHint: email.trim(),
            })
            .catch(() => null);
          if (!link || link.error) router.replace("/settings?link=failed");
          return;
        }
        router.replace(destination());
      }
    } catch {
      setError("Couldn’t reach Groove. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-8">
      <Link href="/" className="mb-7 flex items-center justify-center gap-3">
        <span className="grid h-12 w-12 place-items-center rounded-full bg-cream text-ink">
          <Music4 fill="currentColor" />
        </span>
        <span className="text-3xl font-extrabold tracking-tight">Groove</span>
      </Link>
      <form
        className="space-y-4 rounded-[2rem] border border-softwhite/10 bg-panel p-6 sm:p-8"
        onSubmit={(e) => {
          e.preventDefault();
          void run("email");
        }}
      >
        <h1 className="text-2xl font-bold">
          {challenge
            ? "Check your email"
            : signup
              ? "Create your account"
              : "Welcome back"}
        </h1>
        {challenge ? (
          <>
            <p className="text-sm text-mist break-words">
              Enter the six-digit code sent to <strong>{email.trim()}</strong>.
              It expires in 5 minutes.
            </p>
            <label className="block text-sm font-semibold">
              Email code
              <input
                className="field mt-2 text-center text-2xl tracking-[0.3em]"
                autoFocus
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{6}"
                required
                value={code}
                disabled={!!busy}
                onChange={(e) =>
                  setCode(e.target.value.replace(/[^0-9]/g, "").slice(0, 6))
                }
              />
            </label>
            <button
              type="button"
              className="text-sm text-cream disabled:text-mist"
              disabled={!!busy || seconds > 0}
              onClick={() => void run("email", true)}
            >
              {seconds ? `Resend in ${seconds}s` : "Resend code"}
            </button>
          </>
        ) : (
          <fieldset disabled={!!busy} className="space-y-4">
            {options.google && !resumeGoogle && (
              <>
                <button
                  type="button"
                  disabled={!!busy}
                  onClick={() => void run("google")}
                  className="flex w-full items-center justify-center gap-2 rounded-full bg-white py-3 font-bold text-ink disabled:opacity-60"
                >
                  {busy === "google" && (
                    <Spinner className="h-4 w-4 border-ink/30 border-t-ink" />
                  )}
                  Continue with Google
                </button>
                <div className="flex items-center gap-3 text-xs text-mist">
                  <span className="h-px flex-1 bg-softwhite/15" />
                  or use your email
                  <span className="h-px flex-1 bg-softwhite/15" />
                </div>
              </>
            )}
            {signup && (
              <label className="block text-sm font-semibold text-mist">
                Display name
                <input
                  required
                  name="name"
                  autoComplete="name"
                  maxLength={80}
                  className="field mt-2"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                />
              </label>
            )}
            <label className="block text-sm font-semibold text-mist">
              Email
              <input
                type="email"
                name="email"
                required
                autoComplete="email"
                className="field mt-2"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </label>
            <div>
              <label
                className="text-sm font-semibold text-mist"
                htmlFor="password"
              >
                Password
              </label>
              <div className="relative mt-2">
                <input
                  id="password"
                  name="password"
                  type={visible ? "text" : "password"}
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete={signup ? "new-password" : "current-password"}
                  className="field"
                  style={{ paddingRight: "3rem" }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    signup ? "At least 8 characters" : "Your password"
                  }
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 px-4 text-mist"
                  aria-label={visible ? "Hide password" : "Show password"}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            {!signup && options.email && (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => void run("reset")}
                className="text-sm font-semibold text-cream"
              >
                {busy === "reset" ? "Requesting link…" : "Forgot password?"}
              </button>
            )}
          </fieldset>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-400/10 p-3 text-sm text-red-100"
          >
            {error}
          </p>
        )}
        {resumeGoogle && (
          <p className="text-sm text-mist">
            Sign in once with your matching email, password and code. Groove
            will then connect Google to your existing library.
          </p>
        )}
        {resumeGoogle && (
          <button
            type="button"
            disabled={!!busy}
            className="text-sm text-cream"
            onClick={() => {
              setResumeGoogle(false);
              setNotice("");
              history.replaceState(null, "", "/login" + suffix);
            }}
          >
            Continue without linking Google
          </button>
        )}
        {notice && (
          <p role="status" className="text-sm">
            {notice}
          </p>
        )}
        <button
          disabled={!!busy}
          type="submit"
          className="flex w-full items-center justify-center gap-2 rounded-full bg-cream py-3 font-bold text-ink disabled:opacity-60"
        >
          {busy === "email" && (
            <Spinner className="h-4 w-4 border-ink/30 border-t-ink" />
          )}
          {challenge
            ? resumeGoogle
              ? "Verify and connect Google"
              : "Verify and continue"
            : signup
              ? "Create account"
              : resumeGoogle
                ? "Sign in and connect Google"
                : "Sign in"}
        </button>
        {challenge ? (
          <button
            type="button"
            className="w-full text-sm text-mist"
            disabled={!!busy}
            onClick={() => {
              setChallenge(false);
              setCode("");
              setError("");
              setVisible(false);
            }}
          >
            Back to email
          </button>
        ) : (
          <p className="text-center text-sm text-mist">
            {signup ? "Already have an account?" : "New to Groove?"}{" "}
            <Link
              className="font-semibold text-cream"
              href={(signup ? "/login" : "/signup") + suffix}
            >
              {signup ? "Sign in" : "Create an account"}
            </Link>
          </p>
        )}
      </form>
      <LegalLinks notice />
    </main>
  );
}
