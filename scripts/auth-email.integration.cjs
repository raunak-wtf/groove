// Run against a test database with node --env-file=.env --require tsx/cjs scripts/auth-email.integration.cjs
const { randomUUID } = require("node:crypto"),
  assert = require("node:assert/strict");
const origin = "http://localhost:3000",
  email = randomUUID() + "@example.invalid",
  password = randomUUID();
process.env.BETTER_AUTH_URL = origin;
process.env.RESEND_API_KEY = "mock";
let pin,
  link,
  mail = [];
global.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  assert.equal(body.to[0], email);
  assert.equal(body.from, "Groove <Notify@groove.raunak.wtf>");
  assert.ok(body.html.includes("@media"));
  mail.push(body.subject);
  pin = body.text.match(/\b\d{6}\b/)?.[0] || pin;
  link = body.text.split("\n").find((l) => l.startsWith("http")) || link;
  return new Response("{}");
};
const { auth } = require(process.cwd() + "/src/lib/auth.ts"),
  sql = require(process.cwd() + "/src/db/index.ts").db.$client;
async function req(
  path,
  otp,
  expected,
  data = { email, password, name: "Code test" },
) {
  const r = await auth.handler(
    new Request(origin + "/api/auth/" + path, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        ...(otp ? { "x-groove-otp": otp } : {}),
      },
      body: JSON.stringify(data),
    }),
  );
  const b = await r.json();
  console.log(path, r.status, b.code || "");
  if (expected === 200) assert.ok(b.token || b.status || b.success);
  else {
    assert.ok(!b.token && !r.headers.get("set-auth-token"));
    assert.equal(b.code, expected);
  }
  return b;
}
(async () => {
  try {
    const up = "sign-up/email",
      login = "sign-in/email";
    await req(up, null, "OTP_REQUIRED");
    assert.equal(
      (await sql`select 1 from "user" where email=${email}`).length,
      0,
    );
    await req(up, null, "OTP_REQUIRED");
    assert.equal(mail.length, 1);
    await req(up, pin === "000000" ? "000001" : "000000", "INVALID_OTP");
    const created = await req(up, pin, 200);
    assert.equal(created.user.emailVerified, true);
    assert.equal(mail.length, 2);
    await req(login, pin, "INVALID_OTP");
    await req(login, null, "OTP_REQUIRED");
    const code = pin;
    const signed = await req(login, code, 200);
    await req(login, code, "INVALID_OTP");
    const changed = await auth.handler(
      new Request(origin + "/api/auth/change-password", {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          authorization: "Bearer " + signed.token,
        },
        body: JSON.stringify({
          currentPassword: password,
          newPassword: randomUUID(),
        }),
      }),
    );
    assert.equal(changed.status, 200);
    assert.equal(mail.at(-1), "Your password changed");
    await req("request-password-reset", null, 200, {
      email,
      redirectTo: origin + "/reset-password",
    });
    const redirect = await auth.handler(new Request(link));
    const token = new URL(
      redirect.headers.get("location"),
      origin,
    ).searchParams.get("token");
    await req("reset-password", null, 200, {
      token,
      newPassword: randomUUID(),
    });
    assert.deepEqual(mail, [
      "Verify your email",
      "Welcome to Groove",
      "Your Groove sign-in code",
      "Your password changed",
      "Reset your password",
      "Your password changed",
    ]);
    console.log("Email flow passed");
  } finally {
    await sql`delete from "user" where email=${email} and role='user'`;
    await sql.end();
  }
})().catch((e) => {
  console.log(
    e.name,
    e.stack
      .split("\n")
      .filter((l) => l.includes("auth-email"))
      .slice(-2),
  );
  process.exitCode = 1;
});
