import { test } from "node:test";
import assert from "node:assert/strict";
import { sessionProblem, type Session } from "./guard-rules";

const NOW = new Date("2026-11-28T12:00:00Z");
function session(role: "admin" | "member", reauthAt?: Date): Session {
  return { id: "s1", user: { id: "u1", email: "a@b.test", name: "A", role }, createdAt: new Date(0), reauthAt };
}

test("a route that needs nothing never refuses", () => {
  assert.equal(sessionProblem(null, {}, NOW), null);
  assert.equal(sessionProblem(null, { body: true }, NOW), null);
});

test("no session is 401 for session, admin and recent routes", () => {
  for (const need of [{ session: true }, { admin: true }, { recent: true }] as const) {
    assert.deepEqual(sessionProblem(null, need, NOW), { status: 401, body: { error: "Sign in required" } });
  }
});

test("a member on an admin route is 403 Admins only", () => {
  assert.deepEqual(sessionProblem(session("member"), { session: true, admin: true }, NOW), {
    status: 403,
    body: { error: "Admins only" },
  });
  assert.equal(sessionProblem(session("admin"), { session: true, admin: true }, NOW), null);
});

test("a stale or missing reauth is 403 with code reauth; a recent one passes", () => {
  const refusal = { status: 403, body: { error: "Confirm your password to continue", code: "reauth" } };
  assert.deepEqual(sessionProblem(session("member"), { session: true, recent: true }, NOW), refusal);
  const old = new Date(NOW.getTime() - 10 * 60 * 1000);
  assert.deepEqual(sessionProblem(session("member", old), { session: true, recent: true }, NOW), refusal);
  const fresh = new Date(NOW.getTime() - 10 * 60 * 1000 + 1);
  assert.equal(sessionProblem(session("member", fresh), { session: true, recent: true }, NOW), null);
});

test("admin is checked before recent", () => {
  assert.equal(sessionProblem(session("member"), { admin: true, recent: true }, NOW)?.body.error, "Admins only");
});

test("a reauthAt in the future is not recent", () => {
  const future = new Date(NOW.getTime() + 1000);
  assert.equal(sessionProblem(session("member", future), { session: true, recent: true }, NOW)?.body.code, "reauth");
});
