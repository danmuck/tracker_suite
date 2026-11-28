import { test } from "node:test";
import assert from "node:assert/strict";
import { ADDRESS_LIMIT, EMAIL_LIMIT, WINDOW_MS, afterFailure, throttleDecision } from "./throttle-rules";

const T0 = new Date("2026-01-01T00:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

type Recorded = ReturnType<typeof afterFailure>;

/** Fails `n` allowed attempts, one second apart from `start`; returns the state. */
function failTimes(n: number, limit = 5, start = T0): Recorded | null {
  let state: Recorded | null = null;
  for (let i = 0; i < n; i++) {
    const now = new Date(start.getTime() + i * 1000);
    assert.equal(throttleDecision(state, limit, now).allowed, true, `attempt ${i + 1}`);
    state = afterFailure(state, limit, now);
  }
  return state;
}

test("constants", () => {
  assert.equal(EMAIL_LIMIT, 5);
  assert.equal(ADDRESS_LIMIT, 20);
  assert.equal(WINDOW_MS, 15 * 60_000);
});

test("no state: allowed", () => {
  assert.deepEqual(throttleDecision(null, 5, T0), { allowed: true, retryAfterSeconds: 0 });
});

test("four failures are all allowed; the fifth is allowed and then the next is refused with 60", () => {
  const state = failTimes(5);
  assert.equal(state!.count, 5);
  // the fifth failure happened at 4 s and blocks for 60 s from then
  assert.deepEqual(throttleDecision(state, 5, at(4000)), { allowed: false, retryAfterSeconds: 60 });
  assert.equal(failTimes(4)!.blockedUntil, undefined);
});

test("an obedient client waits exactly Retry-After, is then allowed, and sees the wait double to the cap", () => {
  let state: Recorded | null = failTimes(5);
  let now = at(4000);
  const seen: number[] = [];
  for (let i = 0; i < 8; i++) {
    const refused = throttleDecision(state, 5, now);
    assert.equal(refused.allowed, false);
    seen.push(refused.retryAfterSeconds);
    now = new Date(now.getTime() + refused.retryAfterSeconds * 1000);
    assert.equal(throttleDecision(state, 5, now).allowed, true);
    state = afterFailure(state, 5, now);
  }
  assert.deepEqual(seen, [60, 120, 240, 480, 960, 1920, 3600, 3600]);
});

test("an early retry is refused with the time left and nothing changes; at the block's end it is allowed", () => {
  const state = failTimes(1, 1);
  assert.deepEqual(state!.blockedUntil, at(60_000));
  const before = JSON.stringify(state);
  assert.deepEqual(throttleDecision(state, 1, at(30_000)), { allowed: false, retryAfterSeconds: 30 });
  assert.equal(JSON.stringify(state), before);
  assert.deepEqual(throttleDecision(state, 1, at(60_000)), { allowed: true, retryAfterSeconds: 0 });
});

test("one millisecond before blockedUntil: refused with 1; at blockedUntil: allowed", () => {
  const state = failTimes(1, 1);
  assert.deepEqual(throttleDecision(state, 1, at(59_999)), { allowed: false, retryAfterSeconds: 1 });
  assert.equal(throttleDecision(state, 1, at(60_000)).allowed, true);
});

test("a blocked state turns stale exactly 15 minutes after blockedUntil; a failure then starts over", () => {
  const state = failTimes(1, 1);
  const stale = at(60_000 + WINDOW_MS);
  // still counted one millisecond earlier: the next failure raises the count
  assert.equal(afterFailure(state, 1, new Date(stale.getTime() - 1)).count, 2);
  const fresh = afterFailure(state, 1, stale);
  assert.equal(fresh.count, 1);
  assert.equal(fresh.windowStart.getTime(), stale.getTime());
  assert.equal(throttleDecision(state, 1, stale).allowed, true);
});

test("a never-blocked state turns stale exactly 15 minutes after windowStart", () => {
  const state = failTimes(2);
  assert.equal(state!.blockedUntil, undefined);
  assert.equal(afterFailure(state, 5, at(WINDOW_MS - 1)).count, 3);
  const fresh = afterFailure(state, 5, at(WINDOW_MS));
  assert.equal(fresh.count, 1);
  assert.equal(fresh.blockedUntil, undefined);
});

test("expiresAt is the moment the state turns stale", () => {
  const unblocked = failTimes(1);
  assert.equal(unblocked!.expiresAt.getTime(), T0.getTime() + WINDOW_MS);
  const blocked = failTimes(1, 1);
  assert.equal(blocked!.expiresAt.getTime(), at(60_000 + WINDOW_MS).getTime());
});

test("the limit is a parameter", () => {
  const state = failTimes(ADDRESS_LIMIT, ADDRESS_LIMIT);
  assert.equal(throttleDecision(state, ADDRESS_LIMIT, at(19_000)).allowed, false);
  assert.equal(failTimes(ADDRESS_LIMIT - 1, ADDRESS_LIMIT)!.blockedUntil, undefined);
});
