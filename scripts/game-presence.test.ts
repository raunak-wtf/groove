import test from "node:test";
import assert from "node:assert/strict";
import { GamePresence } from "../src/lib/game-presence";

test("game status expires and late exits cannot clear a newer session", () => {
  const p = new GamePresence();
  p.update("one", "first", "chess", 0);
  assert.equal(p.get("two", 5), null);
  assert.equal(p.get("one", 75000), null);
  p.update("one", "next", "ludo", 90000);
  p.update("one", "first", null, 90001);
  assert.equal(p.get("one", 90002), "ludo");
  p.update("one", "next", null, 90003);
  assert.equal(p.get("one", 90004), null);
});
