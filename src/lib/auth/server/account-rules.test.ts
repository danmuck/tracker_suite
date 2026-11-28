import { test } from "node:test";
import assert from "node:assert/strict";
import { INVITE_MS, RESET_MS, disableProblem, inviteProblem, isObjectId } from "./account-rules";

const ADMIN = { id: "a".repeat(24) };

test("an email with no account and no pending invite may be invited", () => {
  assert.equal(inviteProblem(null, null), null);
});

test("an email with an account or a pending invite is refused with 409", () => {
  const refused = { status: 409, error: "That email already has an account or an invite" };
  assert.deepEqual(inviteProblem({ id: "u" }, null), refused);
  assert.deepEqual(inviteProblem(null, { id: "i" }), refused);
  assert.deepEqual(inviteProblem({ id: "u" }, { id: "i" }), refused);
});

test("an admin cannot disable their own account, whatever the admin count", () => {
  for (const count of [0, 1, 2, 5]) {
    assert.deepEqual(disableProblem({ id: ADMIN.id, role: "admin" }, ADMIN, count), {
      status: 400,
      error: "You cannot disable your own account",
    });
  }
});

test("the last enabled admin cannot be disabled", () => {
  const other = { id: "b".repeat(24), role: "admin" as const };
  const refused = { status: 400, error: "At least one admin must stay enabled" };
  assert.deepEqual(disableProblem(other, ADMIN, 1), refused);
  assert.deepEqual(disableProblem(other, ADMIN, 0), refused);
  assert.equal(disableProblem(other, ADMIN, 2), null);
});

test("a member may be disabled even when only one admin is enabled", () => {
  assert.equal(disableProblem({ id: "c".repeat(24), role: "member" }, ADMIN, 1), null);
});

test("an admin who is already disabled does not count as the last one", () => {
  const disabled = { id: "b".repeat(24), role: "admin" as const, disabledAt: new Date() };
  assert.equal(disableProblem(disabled, ADMIN, 1), null);
});

test("invites last 72 hours and reset links 1 hour", () => {
  assert.equal(INVITE_MS, 72 * 60 * 60 * 1000);
  assert.equal(RESET_MS, 60 * 60 * 1000);
});

test("isObjectId accepts 24 lowercase hex characters only", () => {
  assert.equal(isObjectId("a".repeat(24)), true);
  assert.equal(isObjectId("0123456789abcdefabcdef01"), true);
  assert.equal(isObjectId("0123456789ABCDEFabcdef01"), false, "uppercase is not the stored form");
  assert.equal(isObjectId("A".repeat(24)), false);
  assert.equal(isObjectId("a".repeat(23)), false);
  assert.equal(isObjectId("a".repeat(25)), false);
  assert.equal(isObjectId("g".repeat(24)), false);
  assert.equal(isObjectId(""), false);
});
