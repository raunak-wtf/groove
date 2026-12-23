import { renderMail, sender } from "../src/lib/groove-mail";
import test from "node:test";
import assert from "node:assert/strict";
import { authOptions } from "../src/lib/auth-options";

test("Google sign-in is opt-in, matches Android to the web project and never returns credentials", () => {
  const original = process.env;
  try {
    process.env = { NODE_ENV: "test" };
    assert.deepEqual(authOptions(), {
      google: false,
      email: false,
      googleServerClientId: null,
    });
    process.env.GOOGLE_CLIENT_ID = "123-web.apps.googleusercontent.com";
    assert.equal(authOptions().google, false);
    process.env.GOOGLE_CLIENT_SECRET = "private-test-value";
    assert.equal(authOptions().google, true);
    for (const id of [
      "",
      "456-mobile.apps.googleusercontent.com",
      process.env.GOOGLE_CLIENT_ID,
    ]) {
      process.env.GOOGLE_ANDROID_CLIENT_ID = id;
      assert.equal(authOptions().googleServerClientId, null);
    }
    process.env.GOOGLE_ANDROID_CLIENT_ID =
      "123-mobile.apps.googleusercontent.com";
    assert.deepEqual(authOptions(), {
      google: true,
      email: false,
      googleServerClientId: process.env.GOOGLE_CLIENT_ID,
    });
    process.env.RESEND_API_KEY = "test";
    assert.equal(authOptions().email, true);
  } finally {
    process.env = original;
  }
});

test("Groove transactional emails have readable plain text and responsive HTML", () => {
  assert.equal(sender, "Groove <Notify@groove.raunak.wtf>");
  for (const kind of ["login", "signup"] as const) {
    const mail = renderMail({ kind, code: "010234" });
    assert.match(mail.html, /010234/);
    assert.match(mail.text, /010234/);
    assert.match(mail.html, /@media/);
    assert.doesNotMatch(mail.subject, /010234/);
  }
  for (const kind of ["reset", "verify"] as const) {
    const url = "https://groove.raunak.wtf/link?a=1&b=2";
    const mail = renderMail({ kind, url });
    assert.ok(mail.text.includes(url));
    assert.ok(mail.html.includes("?a=1&amp;b=2"));
  }
  for (const kind of ["welcome", "changed"] as const) {
    const mail = renderMail({ kind });
    assert.match(mail.html, /groove\.raunak\.wtf/);
    assert.match(mail.text, /Groove/);
  }
});
