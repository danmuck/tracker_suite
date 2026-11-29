import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { EVENT_LABELS, eventLabel } from "./event-labels";

test("every event kind the server records has a plain label", () => {
  const source = readFileSync(join(process.cwd(), "src", "lib", "auth", "server", "events.ts"), "utf8");
  const union = source.slice(source.indexOf("export type AuthEventKind"), source.indexOf(";", source.indexOf("export type AuthEventKind")));
  const kinds = [...union.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(kinds.length >= 19);
  assert.deepEqual(kinds.filter((kind) => !(kind in EVENT_LABELS)), []);
  assert.deepEqual(Object.keys(EVENT_LABELS).sort(), [...kinds].sort());
});

test("labels use the app's words", () => {
  assert.equal(eventLabel("reauth_failed"), "Password confirmation failed");
  assert.equal(eventLabel("sign_in"), "Signed in");
  for (const label of Object.values(EVENT_LABELS)) assert.doesNotMatch(label, /log ?in|reauth/i);
});

test("an unknown kind still reads as words", () => {
  assert.equal(eventLabel("something_new"), "Something new");
});
