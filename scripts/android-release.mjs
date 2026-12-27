// Only the offline signing workstation needs the private key or APK.
import { readFileSync, writeFileSync } from "node:fs";
import { createHash, createPublicKey, verify, sign } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const [mode, filename, code, versionName] = process.argv.slice(2);
const target = "config/android-release.json";
const publicKey = createPublicKey({ key: Buffer.from(readFileSync("config/android-release.pub","utf8"), "base64"), format:"der", type:"spki" });
function bytes(m) {
  assert(Number.isInteger(m.versionCode) && m.versionCode > 0 && m.versionCode <= 2100000000);
  assert(typeof m.versionName === "string" && /^\d+\.\d+\.\d+$/.test(m.versionName) && m.versionName.length <= 16);
  assert.equal(m.apk, "/api/app/latest/apk");
  assert(/^[0-9a-f]{64}$/.test(m.sha256));
  assert(Number.isInteger(m.sizeBytes) && m.sizeBytes > 0 && m.sizeBytes <= 134217728);
  return Buffer.from(["groove-release-v1","com.groove.music",m.versionCode,m.versionName,m.apk,m.sha256,m.sizeBytes].join("\n"));
}
assert(["sign","check"].includes(mode));
let m;
if (mode === "sign") {
  assert(Number(code) >= 63, "Legacy APKs are pinned to the existing signed baseline");
  const apk = readFileSync(filename);
  execFileSync("groove-android/scripts/verify-release.sh", [filename,code,versionName], {stdio:"inherit"});
  assert(apk.equals(readFileSync(filename)), "APK changed during verification");
  m = { versionCode:Number(code), versionName, apk:"/api/app/latest/apk", sha256:createHash("sha256").update(apk).digest("hex"), sizeBytes:apk.length };
  const key = readFileSync(join(homedir(),".config","groove-release","manifest.pem"));
  m.releaseSignature = sign("sha256",bytes(m),key).toString("base64");
} else m = JSON.parse(readFileSync(target,"utf8"));
assert(verify("sha256",bytes(m),publicKey,Buffer.from(m.releaseSignature,"base64")), "Invalid release signature");
if (mode === "sign") writeFileSync(target, JSON.stringify(m,null,2)+"\n");
console.log("Verified release", m.versionName, m.versionCode, m.sha256);
