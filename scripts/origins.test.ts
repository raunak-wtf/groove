import assert from "node:assert/strict";
import test from "node:test";
import { acceptsWriteOrigin, configuredOrigins } from "../src/lib/origins";

const site = "https://groove.raunak.wtf";
const upstream = "http://localhost:3000";
const trusted = configuredOrigins(site + "/", "", "");

test("a proxied browser write accepts a public URL configured with a trailing slash", () => {
  const headers = new Headers({ origin: site, "sec-fetch-site": "same-origin" });
  assert.equal(acceptsWriteOrigin(headers, upstream, trusted), true);
  assert.deepEqual(configuredOrigins("", site + "/", ""), [site]);
});

test("normalizes configured URLs and preserves exact native origins", () => {
  assert.deepEqual(configuredOrigins(site + "/api/auth", site, " https://EXAMPLE.org:443/ , exp://localhost:8081, invalid, null"), [
    site, "https://example.org", "exp://localhost:8081",
  ]);
});

test("rejects other hosts, schemes, ports, opaque and cross-site origins", () => {
  for (const origin of [site + ".example.org", "http://groove.raunak.wtf", site + ":444", "null"]) {
    assert.equal(acceptsWriteOrigin(new Headers({ origin }), upstream, trusted), false);
  }
  const crossSite = new Headers({ origin: site, "sec-fetch-site": "cross-site" });
  assert.equal(acceptsWriteOrigin(crossSite, upstream, trusted), false);
});
