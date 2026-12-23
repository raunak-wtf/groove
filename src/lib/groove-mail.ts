const site = "https://groove.raunak.wtf";
export const sender = "Groove <Notify@groove.raunak.wtf>";
type Mail =
  | { kind: "signup" | "login"; code: string }
  | { kind: "reset" | "verify"; url: string }
  | { kind: "welcome" | "changed" };

const copy = {
  signup: [
    "Verify your email",
    "Enter this code in Groove to finish creating your account.",
  ],
  login: [
    "Your Groove sign-in code",
    "Enter this code in Groove to finish signing in.",
  ],
  reset: [
    "Reset your password",
    "Choose a new password for Groove. This link expires in one hour.",
  ],
  verify: [
    "Confirm your email",
    "Confirm this address to finish verifying your Groove account.",
  ],
  welcome: [
    "Welcome to Groove",
    "Your library is ready. Start with a favourite song, build a playlist or invite a friend to a Jam.",
  ],
  changed: [
    "Your password changed",
    "Your Groove password was updated. If you didn’t make this change, reset your password immediately and review your active sessions.",
  ],
};
function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderMail(mail: Mail) {
  const [subject, intro] = copy[mail.kind];
  const code = "code" in mail ? mail.code : "";
  const link =
    "url" in mail
      ? mail.url
      : site + (mail.kind === "changed" ? "/login" : "/home");
  const label =
    mail.kind === "reset"
      ? "Reset password"
      : mail.kind === "verify"
        ? "Verify email"
        : mail.kind === "changed"
          ? "Go to sign-in"
          : "Open Groove";
  const note = code
    ? "Expires in 5 minutes. Never share this code, even with someone claiming to work for Groove."
    : mail.kind === "welcome" || mail.kind === "changed"
      ? ""
      : "If you didn’t request this, you can ignore this email.";
  const text = [
    subject,
    intro,
    code || label + "\n" + link,
    note,
    "Groove by Cognixai.in · groove.raunak.wtf",
  ]
    .filter(Boolean)
    .join("\n\n");
  const html = `<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${subject}</title><style>@media(max-width:480px){.card{padding:26px 20px!important}.otp{font-size:31px!important;letter-spacing:5px!important}}</style></head>
<body style="margin:0;background:#19163d;color:#f7f5ff;font-family:Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${intro}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#19163d"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#302875" style="max-width:540px;border-radius:28px">
<tr><td class="card" style="padding:40px;color:#f7f5ff">
<div style="color:#f6ff8d;font:italic bold 32px Georgia,serif">♫ Groove</div>
<h1 style="font-size:28px;line-height:1.2;margin:34px 0 12px">${subject}</h1>
<p style="color:#e0dcff;line-height:1.6;margin:0 0 24px">${intro}</p>
${
  code
    ? `<div class="otp" style="font:bold 38px monospace;letter-spacing:8px;text-align:center;border-radius:18px;padding:18px 0;background:#f6ff8d;color:#241c60">${escapeHtml(code)}</div>`
    : `<a href="${escapeHtml(link)}" style="display:inline-block;border-radius:36px;background:#f6ff8d;color:#241c60;text-decoration:none;font-weight:bold;padding:16px 26px">${label} &rarr;</a>`
}
${note ? `<p style="font-size:14px;line-height:1.6;color:#d4cff9;margin:24px 0 0">${note}</p>` : ""}
</td></tr></table><p style="font-size:12px;color:#bbb5ed">Groove by Cognixai.in &nbsp;·&nbsp; <a style="color:#d4cff9" href="${site}">groove.raunak.wtf</a></p>
</td></tr></table></body></html>`;
  return { subject, text, html };
}

export async function sendMail(
  email: string,
  mail: Mail,
  idempotencyKey?: string,
) {
  const key = process.env.RESEND_API_KEY?.trim();
  if (!key) throw new Error("Email delivery is not configured");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: JSON.stringify({ from: sender, to: [email], ...renderMail(mail) }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error("Email delivery failed (" + res.status + ")");
}

export async function notify(
  email: string,
  kind: "welcome" | "changed",
  key?: string,
) {
  try {
    await sendMail(email, { kind }, key);
  } catch {
    console.warn("Groove could not send " + kind + " email");
  }
}
