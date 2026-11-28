import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { hashToken, newToken } from "./tokens";

test("a token is 43 base64url characters and its hash is SHA-256 hex", () => {
  const { token, hash } = newToken();
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.equal(hash, createHash("sha256").update(token).digest("hex"));
});

test("tokens differ every time", () => {
  assert.notEqual(newToken().token, newToken().token);
});

test("hashToken of a made token equals its hash", () => {
  const { token, hash } = newToken();
  assert.equal(hashToken(token), hash);
});

test("hashToken refuses anything that is not 43 base64url characters", () => {
  const good = newToken().token;
  assert.equal(hashToken(""), null);
  assert.equal(hashToken(good.slice(1)), null);
  assert.equal(hashToken(good + "A"), null);
  assert.equal(hashToken(good.slice(1) + "="), null);
  assert.equal(hashToken(good.slice(1) + "+"), null);
  assert.equal(hashToken(good.slice(1) + " "), null);
  assert.equal(hashToken(good + "\n"), null);
});
