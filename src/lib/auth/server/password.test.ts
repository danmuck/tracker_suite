import { test } from "node:test";
import assert from "node:assert/strict";
import { hash as argonHash } from "@node-rs/argon2";
import { HashBusyError, MAX_WAITING, hashGate } from "./hash-gate";
import { dummyHash, hashPassword, needsRehash, verifyPassword } from "./password";

const PASSWORD = "correct horse battery";

test("hash and verify round trip, with the Argon2id parameters", async () => {
  const hash = await hashPassword(PASSWORD);
  assert.ok(hash.startsWith("$argon2id$"));
  assert.ok(hash.includes("m=65536,t=3,p=1"));
  assert.equal(await verifyPassword(hash, PASSWORD), true);
  assert.equal(await verifyPassword(hash, "another horse battery"), false);
  assert.notEqual(await hashPassword(PASSWORD), hash);
  assert.equal(needsRehash(hash), false);
});

test("a malformed hash verifies as false without throwing", async () => {
  assert.equal(await verifyPassword("not-a-hash", PASSWORD), false);
  assert.equal(await verifyPassword("", PASSWORD), false);
});

test("needsRehash flags weaker or unparseable hashes", async () => {
  const weak = await argonHash(PASSWORD, { memoryCost: 19456, timeCost: 3, parallelism: 1 });
  assert.ok(weak.startsWith("$argon2id$"));
  assert.ok(weak.includes("m=19456"));
  assert.equal(needsRehash(weak), true);
  assert.equal(needsRehash("not-a-hash"), true);
  assert.equal(needsRehash("$argon2i$v=19$m=65536,t=3,p=1$c2FsdHNhbHQ$aGFzaGhhc2g"), true);
});

test("the dummy hash is computed once, on first use, and matches no known password", async () => {
  assert.equal(dummyHash(), dummyHash());
  const dummy = await dummyHash();
  assert.ok(dummy.startsWith("$argon2id$"));
  assert.equal(await verifyPassword(dummy, PASSWORD), false);
});

test("composed and decomposed forms of a password verify against each other", async () => {
  const composed = "caf\u00e9 horse battery";
  const decomposed = "cafe\u0301 horse battery";
  assert.notEqual(composed, decomposed);
  assert.equal(await verifyPassword(await hashPassword(composed), decomposed), true);
  assert.equal(await verifyPassword(await hashPassword(decomposed), composed), true);
});

test("a full-width password verifies against its ASCII form", async () => {
  const ascii = "mango glacier lamp";
  const fullWidth = Array.from(ascii, (c) => (c === " " ? "\u3000" : String.fromCodePoint(c.codePointAt(0)! + 0xfee0))).join("");
  assert.equal(await verifyPassword(await hashPassword(fullWidth), ascii), true);
  assert.equal(await verifyPassword(await hashPassword(ascii), fullWidth), true);
});

test("input over 512 characters is refused before hashing", async () => {
  const long = "a".repeat(513);
  await assert.rejects(() => hashPassword(long), /too long/);
  const hash = await hashPassword(PASSWORD);
  assert.equal(await verifyPassword(hash, long), false);
  assert.ok(await hashPassword("a".repeat(512)));
});

test("a full gate is HashBusyError from both hashPassword and verifyPassword, never a false verify", async () => {
  const hash = await hashPassword(PASSWORD);
  const releases: Array<() => void> = [];
  const held = Array.from({ length: 2 + MAX_WAITING }, () =>
    hashGate(() => new Promise<void>((resolve) => releases.push(resolve))),
  );
  await new Promise((r) => setImmediate(r));
  await assert.rejects(verifyPassword(hash, PASSWORD), HashBusyError);
  await assert.rejects(hashPassword(PASSWORD), HashBusyError);
  while (releases.length) {
    releases.shift()!();
    await new Promise((r) => setImmediate(r));
  }
  await Promise.all(held);
  assert.equal(await verifyPassword(hash, PASSWORD), true);
});
