import test from "node:test";
import assert from "node:assert/strict";
import { authOptions } from "../src/lib/auth-options";

test("Google sign-in is opt-in, matches Android to the web project and never returns credentials", () => {
  const original = process.env;
  try {
    process.env = { NODE_ENV: "test" };
    assert.deepEqual(authOptions(), { google: false, email: false, googleServerClientId: null });
    process.env.GOOGLE_CLIENT_ID = "123-web.apps.googleusercontent.com";
    assert.equal(authOptions().google, false);
    process.env.GOOGLE_CLIENT_SECRET = "private-test-value";
    assert.equal(authOptions().google, true);
    for (const id of ["", "456-mobile.apps.googleusercontent.com", process.env.GOOGLE_CLIENT_ID]) {
      process.env.GOOGLE_ANDROID_CLIENT_ID = id;
      assert.equal(authOptions().googleServerClientId, null);
    }
    process.env.GOOGLE_ANDROID_CLIENT_ID = "123-mobile.apps.googleusercontent.com";
    assert.deepEqual(authOptions(), { google: true, email: false, googleServerClientId: process.env.GOOGLE_CLIENT_ID });
    process.env.RESEND_API_KEY = "test";
    assert.equal(authOptions().email,false);
    process.env.EMAIL_FROM = "test@example.invalid";
    assert.equal(authOptions().email,true);
  } finally {
    process.env = original;
  }
});
