import { generateKeyPairSync, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = join(homedir(), ".config", "groove-ota");
const secret = join(dir, "signing.pem");
const pin = "config/android-ota.pub";
const output = "config/android-ota.json";
const mode = process.argv[2];
if (mode === "init") {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  writeFileSync(secret, pair.privateKey.export({ type: "pkcs8", format: "pem" }), { flag: "wx", mode: 0o600 });
  writeFileSync(pin, pair.publicKey.export({ type: "spki", format: "der" }).toString("base64"), { flag: "wx" });
}
assert(["init", "sign", "check"].includes(mode), "Use sign or check");
const key = createPublicKey({ key: Buffer.from(readFileSync(pin,"utf8"), "base64"), type:"spki", format:"der" });
const config = JSON.parse(readFileSync("config/android-ui.json"));
const { ui } = config;
const range = (x, min, max) => assert(Number.isInteger(x) && x >= min && x <= max, "Invalid value " + x);
const fields = { dockWidth:[260,400], dockHeight:[48,64], iconSize:[20,28], indicatorHeight:[30,44],
  slideMs:[0,400], miniCover:[36,52], miniGap:[2,12], previousFrom:[324,460], carouselMs:[3500,20000],
  quickPicks:[4,24], searchDelayMs:[150,750], externalDelayMs:[300,1200] };
assert.deepEqual(Object.keys(config).sort(), ["maxBuild","minBuild","revision","rollout","schema","ui"]);
assert.equal(config.schema,1);
range(config.revision,1,2147483647);
range(config.minBuild,52,2147483647);
range(config.maxBuild,config.minBuild,2147483647);
range(config.rollout,0,100);
assert(ui && typeof ui === "object");
assert(Array.isArray(ui.quickCreate) && new Set(ui.quickCreate).size === ui.quickCreate.length);
assert(ui.quickCreate.every(id => ["blend","jam","playlist","games"].includes(id)));
assert.deepEqual([...ui.dock].sort(), ["chat","home","library","search","settings"]);
assert(Array.isArray(ui.shelves) && new Set(ui.shelves).size === ui.shelves.length && ui.shelves.includes("trending"));
assert(ui.shelves.every(k => ["daily","repeat","discover","radar","mood","radio","trending","new"].includes(k)));
assert(["groove","mint","peach"].includes(ui.accent));
assert.equal(typeof ui.spotlight,"boolean");
assert.deepEqual(Object.keys(ui).sort(), [...Object.keys(fields),"dock","quickCreate","shelves","accent","spotlight"].sort());
for (const [name, bounds] of Object.entries(fields)) range(ui[name], ...bounds);
const data = Buffer.from(JSON.stringify(config));
const read = () => JSON.parse(readFileSync(output));
if (mode === "sign") assert(config.revision > JSON.parse(Buffer.from(read().payload,"base64")).revision, "Increase revision");
const envelope = mode === "check" ? read() : {
  payload:data.toString("base64"), signature:sign("sha256",data,readFileSync(secret)).toString("base64")
};
assert.equal(envelope.payload,data.toString("base64"),"Unsigned edits");
assert(envelope.payload.length <= 8192 && verify("sha256",data,key,Buffer.from(envelope.signature,"base64")));
if (mode !== "check") writeFileSync(output, JSON.stringify(envelope,null,2)+"\n",{flag:mode==="init"?"wx":"w"});
console.log("Verified Android UI revision",config.revision);
