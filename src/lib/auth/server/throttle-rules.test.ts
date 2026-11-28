import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ADDRESS_LIMIT,
  EMAIL_LIMIT,
  WINDOW_MS,
  afterFailure,
  refundState,
  takeState,
  throttleDecision,
  type ThrottleState,
} from "./throttle-rules";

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


test("takeState: limit sequential takes are allowed, the next is refused with 60", () => {
  let state: { count: number; windowStart: Date; blockedUntil?: Date } | null = null;
  for (let i = 0; i < EMAIL_LIMIT; i++) {
    const r = takeState(state, EMAIL_LIMIT, T0);
    assert.equal(r.allowed, true);
    if (r.allowed) state = r.next;
  }
  assert.equal(state?.count, EMAIL_LIMIT);
  const refused = takeState(state, EMAIL_LIMIT, T0);
  assert.deepEqual(refused, { allowed: false, retryAfterSeconds: 60 });
});

/** Takes one attempt on `state` at `now` (it must be allowed) and returns the new state and its record. */
function take(state: Recorded | ThrottleState | null, now: Date) {
  const r = takeState(state, EMAIL_LIMIT, now);
  assert.equal(r.allowed, true);
  if (!r.allowed) throw new Error("refused");
  return r;
}

const shape = (s: { count: number; windowStart: Date; blockedUntil?: Date } | null) =>
  s && { count: s.count, windowStart: s.windowStart, blockedUntil: s.blockedUntil };

test("refundState: take then refund on a fresh key leaves count 0 and no block", () => {
  const { next, record } = take(null, T0);
  const back = refundState(next, record);
  assert.equal(back?.count, 0);
  assert.equal(back?.blockedUntil, undefined);
});

test("refundState: count 6 with an expired block, take, refund: the state read before the take", () => {
  const prior: ThrottleState = { count: 6, windowStart: T0, blockedUntil: at(60_000) };
  const now = at(120_000);
  const { next, record } = take(prior, now);
  assert.equal(next.count, 7);
  assert.ok(next.blockedUntil && next.blockedUntil.getTime() > now.getTime(), "the take stored a fresh block");
  const back = refundState(next, record);
  assert.deepEqual(shape(back), shape(prior));
  assert.equal(back?.expiresAt.getTime(), at(60_000).getTime() + WINDOW_MS, "still stale 15 minutes after the old block, as before");
});

test("refundState: giving back the limit-th attempt removes the block it set", () => {
  let state: Recorded | null = null;
  for (let i = 0; i < EMAIL_LIMIT - 1; i++) state = afterFailure(state, EMAIL_LIMIT, T0);
  const before = shape(state);
  const { next, record } = take(state, T0);
  assert.ok(next.blockedUntil);
  const back = refundState(next, record);
  assert.equal(back?.count, EMAIL_LIMIT - 1);
  assert.deepEqual(shape(back), before);
});

test("refundState: when another attempt changed the block since this take, that block stays", () => {
  const { next, record } = take({ count: EMAIL_LIMIT - 1, windowStart: T0 }, T0);
  // a later attempt on the same key took after this one and stored its own, longer block
  const later = take({ ...next, blockedUntil: undefined }, at(1000)).next;
  const stored: ThrottleState = { count: later.count, windowStart: later.windowStart, blockedUntil: later.blockedUntil };
  const back = refundState(stored, record);
  assert.equal(back?.count, EMAIL_LIMIT);
  assert.deepEqual(back?.blockedUntil, later.blockedUntil);
});

test("refundState: nothing to give back at 0 or with no state; expiresAt follows the new state", () => {
  const record = { before: undefined, after: undefined };
  assert.equal(refundState(null, record), null);
  assert.equal(refundState({ count: 0, windowStart: T0 }, record), null);
  const back = refundState({ count: 2, windowStart: T0 }, record);
  assert.equal(back?.count, 1);
  assert.equal(back?.expiresAt.getTime(), T0.getTime() + WINDOW_MS);
});
