import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HARD_MS,
  cookieExpiry,
  IDLE_MS,
  REAUTH_MS,
  TOUCH_MS,
  isRecent,
  nextExpiry,
  predatesPassword,
  sessionState,
  shouldTouch,
} from "./session-rules";

const DAY = 86_400_000;
const T0 = new Date("2026-01-01T00:00:00Z");
const at = (base: Date, ms: number) => new Date(base.getTime() + ms);

test("constants", () => {
  assert.equal(IDLE_MS, 14 * DAY);
  assert.equal(HARD_MS, 60 * DAY);
  assert.equal(TOUCH_MS, 5 * 60_000);
  assert.equal(REAUTH_MS, 10 * 60_000);
});

test("a fresh session is ok", () => {
  const s = { createdAt: T0, lastUsedAt: T0, expiresAt: at(T0, IDLE_MS) };
  assert.equal(sessionState(s, T0), "ok");
});

test("idle: ok one millisecond before 14 days, expired at 14 days", () => {
  const s = { createdAt: T0, lastUsedAt: T0, expiresAt: at(T0, 100 * DAY) };
  assert.equal(sessionState(s, at(T0, IDLE_MS - 1)), "ok");
  assert.equal(sessionState(s, at(T0, IDLE_MS)), "expired");
});

test("hard: ok one millisecond before 60 days, expired at 60 days, however recently used", () => {
  const s = { createdAt: T0, lastUsedAt: at(T0, HARD_MS - 1000), expiresAt: at(T0, 100 * DAY) };
  assert.equal(sessionState(s, at(T0, HARD_MS - 1)), "ok");
  assert.equal(sessionState(s, at(T0, HARD_MS)), "expired");
});

test("stored expiry: ok one millisecond before, expired at it", () => {
  const s = { createdAt: T0, lastUsedAt: T0, expiresAt: at(T0, DAY) };
  assert.equal(sessionState(s, at(T0, DAY - 1)), "ok");
  assert.equal(sessionState(s, at(T0, DAY)), "expired");
});

test("nextExpiry is now + 14 days early on, createdAt + 60 days near the end", () => {
  assert.equal(nextExpiry(T0, at(T0, DAY)).getTime(), at(T0, DAY + IDLE_MS).getTime());
  assert.equal(nextExpiry(T0, at(T0, 50 * DAY)).getTime(), at(T0, HARD_MS).getTime());
  // exactly where the two meet
  assert.equal(nextExpiry(T0, at(T0, HARD_MS - IDLE_MS)).getTime(), at(T0, HARD_MS).getTime());
  assert.equal(nextExpiry(T0, at(T0, HARD_MS - IDLE_MS - 1)).getTime(), at(T0, HARD_MS - 1).getTime());
});

test("shouldTouch only once 5 minutes have passed", () => {
  assert.equal(shouldTouch(T0, at(T0, TOUCH_MS - 1)), false);
  assert.equal(shouldTouch(T0, at(T0, TOUCH_MS)), true);
  assert.equal(shouldTouch(T0, at(T0, TOUCH_MS + 1)), true);
});

test("isRecent: within 10 minutes, not at 10 minutes, not undefined, not in the future", () => {
  assert.equal(isRecent(undefined, T0), false);
  assert.equal(isRecent(T0, at(T0, REAUTH_MS - 1)), true);
  assert.equal(isRecent(T0, T0), true);
  assert.equal(isRecent(T0, at(T0, REAUTH_MS)), false);
  assert.equal(isRecent(at(T0, 1), T0), false);
});

test("cookieExpiry is the hard limit after creation", () => {
  const created = new Date("2026-11-28T12:00:00Z");
  assert.equal(cookieExpiry(created).getTime() - created.getTime(), HARD_MS);
});

test("a session made before the last password change is stale; one made at or after it is not", () => {
  const changed = new Date("2026-03-01T12:00:00.000Z");
  assert.equal(predatesPassword(new Date(changed.getTime() - 1), changed), true);
  // the new session of a change, an invite or create-admin can share the change's millisecond
  assert.equal(predatesPassword(changed, changed), false);
  assert.equal(predatesPassword(new Date(changed.getTime() + 1), changed), false);
  // accounts that never recorded a change
  assert.equal(predatesPassword(changed, undefined), false);
  assert.equal(predatesPassword(changed, null), false);
});
