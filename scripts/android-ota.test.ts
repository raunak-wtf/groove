import test from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import { GET } from "../src/app/api/app/latest/route";
import layout from "../config/android-ui.json";

test("web updater keeps APK metadata and serves the exact signed UI settings", async () => {
  const response = await GET(new Request("https://example.org/api/app/latest?build=53"));
  assert.match(response.headers.get("cache-control") ?? "", /no-store/);
  const { apk, versionCode, sha256, sizeBytes, uiUpdate } = await response.json();
  assert.equal(apk, "/api/app/latest/apk");
  assert.ok(versionCode > 0 && sizeBytes > 0);
  assert.match(sha256, /^[a-f0-9]{64}$/);
  const key = createPublicKey({
    key: Buffer.from(readFileSync("config/android-ota.pub", "utf8"), "base64"),
    type: "spki", format: "der",
  });
  const data = Buffer.from(uiUpdate.payload, "base64");
  const signature = Buffer.from(uiUpdate.signature, "base64");
  assert.ok(verify("sha256", data, key, signature));
  assert.deepEqual(JSON.parse(data.toString()), layout);
  data[0] ^= 1;
  assert.equal(verify("sha256", data, key, signature), false);
});

test("existing Android installs still get their compatible signed layout", async () => {
  const response = await GET(new Request("https://example.org/api/app/latest"));
  const { uiUpdate } = await response.json();
  const old = JSON.parse(Buffer.from(uiUpdate.payload, "base64").toString());
  assert.equal(old.maxBuild, 50);
  assert.equal(old.ui.quickCreate, undefined);
});

test("quick create for build 51 excludes the native games action", async () => {
  const response = await GET(new Request("https://example.org/api/app/latest?build=51"));
  const { uiUpdate } = await response.json();
  const payload = JSON.parse(Buffer.from(uiUpdate.payload, "base64").toString());
  assert.equal(payload.maxBuild, 51);
  assert.deepEqual(payload.ui.quickCreate, ["blend","jam","playlist"]);
});

test("APK redirect and signed layout agree with the published Android build", async () => {
  const { GET: download } = await import("../src/app/api/app/latest/apk/route");
  const redirect = await download();
  assert.equal(redirect.status, 302);
  const { versionName, versionCode } = await (await GET(new Request("https://example.org/api/app/latest"))).json();
  assert.equal(redirect.headers.get("Location"),
    `https://github.com/raunak-wtf/groove/releases/download/v${versionName}/Groove-${versionName}.apk`);
  assert.ok(layout.minBuild <= versionCode && versionCode <= layout.maxBuild);
});

test("release signature authenticates the exact updater fields independently of UI rollout", async () => {
  const key = createPublicKey({
    key: Buffer.from(readFileSync("config/android-release.pub", "utf8"), "base64"),
    type: "spki", format: "der",
  });
  for (const build of [50, 61, 63]) {
    const m = await (await GET(new Request("https://example.org/api/app/latest?build=" + build))).json();
    const message = ["groove-release-v1", "com.groove.music", m.versionCode, m.versionName, m.apk, m.sha256, m.sizeBytes];
    const signature = Buffer.from(m.releaseSignature, "base64");
    assert.ok(verify("sha256", Buffer.from(message.join("\n")), key, signature));
    message[5] = "0".repeat(64);
    assert.equal(verify("sha256", Buffer.from(message.join("\n")), key, signature), false);
  }
});
