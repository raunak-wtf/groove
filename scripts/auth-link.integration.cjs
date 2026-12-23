// Run in a separate process with a test DB. No Google or Resend requests.
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const origin = "http://localhost:3000";
process.env.BETTER_AUTH_URL = origin;
process.env.RESEND_API_KEY = "mock";
process.env.GOOGLE_CLIENT_ID = "test-web";
process.env.GOOGLE_CLIENT_SECRET = "mock";
const { auth } = require("../src/lib/auth.ts");
const sql = require("../src/db/index.ts").db.$client;
const email = randomUUID() + "@example.invalid",
  password = randomUUID(),
  sub = randomUUID(),
  nonce = randomUUID();
let pin,
  resetLink,
  welcomes = 0;
global.fetch = async (url, opts) => {
  assert.equal(url, "https://api.resend.com/emails");
  const body = JSON.parse(opts.body);
  assert.equal(body.to[0], email);
  if (body.subject === "Reset your password")
    resetLink = body.text.split("\n").find((line) => line.startsWith("http"));
  if (body.subject === "Welcome to Groove") welcomes++;
  pin = body.text.match(/\b\d{6}\b/)?.[0] || pin;
  return new Response("{}");
};
async function post(path, body, headers = {}) {
  const r = await auth.handler(
    new Request(origin + "/api/auth/" + path, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
  );
  const data = await r.json();
  console.log(path, r.status, data.code || "");
  if (!r.ok) assert.ok(!data.token && !r.headers.get("set-auth-token"));
  return data;
}
(async () => {
  const { SignJWT, generateKeyPair } = await import("jose");
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const provider = (await auth.$context).socialProviders.find(
    (p) => p.id === "google",
  );
  provider.idToken.jwks = publicKey;
  async function identity(extra = {}) {
    const token = await new SignJWT({
      email: email.toUpperCase(),
      name: "Google name",
      hd: "example.invalid",
      email_verified: true,
      nonce,
      ...extra,
    })
      .setProtectedHeader({ alg: "RS256" })
      .setIssuer("https://accounts.google.com")
      .setAudience("test-web")
      .setSubject(sub)
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    return token;
  }
  async function google(extra = {}, headers = {}, path = "sign-in/social") {
    const token = await identity(extra);
    return post(
      path,
      { provider: "google", idToken: { token, nonce } },
      headers,
    );
  }
  const signup = { name: "Original name", email, password };
  try {
    assert.equal((await post("sign-up/email", signup)).code, "OTP_REQUIRED");
    const created = await post("sign-up/email", signup, {
      "x-groove-otp": pin,
    });
    const id = created.user.id;
    assert.ok(!(await google({ email_verified: false })).token);
    assert.ok(!(await google({ hd: undefined })).token);
    // Respect the real sign-in endpoint rate limit.
    await new Promise((resolve) => setTimeout(resolve, 11000));
    const linked = await google();
    assert.equal(linked.user.id, id);
    assert.equal(linked.user.name, signup.name);
    assert.equal((await google()).user.id, id);
    const accounts =
      await sql`select provider_id from account where user_id=${id} order by provider_id`;
    assert.deepEqual(
      accounts.map((a) => a.provider_id),
      ["credential", "google"],
    );
    assert.equal(welcomes, 1);
    await sql`delete from account where user_id=${id} and provider_id='google'`;
    await sql`update "user" set email_verified=false where id=${id}`;
    assert.ok(!(await google()).token);
    assert.equal(
      (await post("sign-in/email", { email, password })).code,
      "OTP_REQUIRED",
    );
    const verified = await post(
      "sign-in/email",
      { email, password },
      { "x-groove-otp": pin },
    );
    const headers = { Authorization: "Bearer " + verified.token };
    assert.ok(
      !(
        await google({ email: "other@example.invalid" }, headers, "link-social")
      ).status,
    );
    assert.equal((await google({}, headers, "link-social")).status, true);
    // Respect the real sign-in endpoint rate limit.
    await new Promise((resolve) => setTimeout(resolve, 11000));
    assert.equal((await google()).user.id, id);
    // Simulate the Google authorization-code exchange while exercising the
    // browser state cookie, callback handler, persistence and session cookie.
    await sql`delete from account where user_id=${id} and provider_id='google'`;
    const start = await auth.handler(
      new Request(origin + "/api/auth/sign-in/social", {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({
          provider: "google",
          callbackURL: "/home",
          disableRedirect: true,
        }),
      }),
    );
    const state = new URL((await start.json()).url).searchParams.get("state");
    assert.ok(state);
    const cookies = (response) =>
      response.headers
        .getSetCookie()
        .map((c) => c.split(";")[0])
        .join("; ");
    provider.validateAuthorizationCode = async ({ code, codeVerifier }) => {
      assert.ok(codeVerifier && code === "test-code");
      return { idToken: await identity() };
    };
    const callback = await auth.handler(
      new Request(
        origin +
          "/api/auth/callback/google?" +
          new URLSearchParams({ state, code: "test-code" }),
        { headers: { cookie: cookies(start) } },
      ),
    );
    assert.equal(
      new URL(callback.headers.get("location"), origin).pathname,
      "/home",
    );
    const session = await auth.handler(
      new Request(origin + "/api/auth/get-session", {
        headers: { cookie: cookies(callback) },
      }),
    );
    assert.equal((await session.json()).user.id, id);
    assert.equal(welcomes, 1);
    console.log("PASS browser OAuth state, callback and session");
    // A Google-only account can add its first password via the recovery link.
    await sql`delete from account where user_id=${id} and provider_id='credential'`;
    await post("request-password-reset", {
      email,
      redirectTo: origin + "/reset-password",
    });
    const reset = await auth.handler(new Request(resetLink));
    const token = new URL(
      reset.headers.get("location"),
      origin,
    ).searchParams.get("token");
    const newPassword = randomUUID();
    assert.ok((await post("reset-password", { token, newPassword })).status);
    const credentials = { email, password: newPassword };
    assert.equal(
      (await post("sign-in/email", credentials)).code,
      "OTP_REQUIRED",
    );
    assert.equal(
      (await post("sign-in/email", credentials, { "x-groove-otp": pin })).user
        .id,
      id,
    );
    assert.equal(
      (await sql`select id from account where user_id=${id}`).length,
      2,
    );
    console.log("PASS Google-only account adds password with email proof");
    console.log(
      "PASS verified auto-link, repeated login, original profile, legacy OTP, mismatched addresses",
    );
  } finally {
    await sql`delete from "user" where email=${email} and name='Original name'`;
    await sql.end();
  }
})().catch((e) => {
  console.error(
    e.name,
    e.stack
      .split("\n")
      .filter((l) => l.includes("auth-link.integration"))
      .slice(-2),
  );
  process.exitCode = 1;
});
