import { test } from "node:test";
import assert from "node:assert/strict";
import { ADDRESS_LIMIT, EMAIL_LIMIT, WINDOW_MS, afterFailure, throttleDecision } from "./throttle-rules";

const T0 = new Date("2026-01-01T00:00:00Z");
const at = (ms: number) => new Date(T0.getTime() + ms);

type State = Parameters<typeof throttleDecision>[0];

test("constants", () => {
  assert.equal(EMAIL_LIMIT, 5);
  assert.equal(ADDRESS_LIMIT, 20);
  assert.equal(WINDOW_MS, 15 * 60_000);
});

test("no state: allowed", () => {
  assert.deepEqual(throttleDecision(null, 5, T0), { allowed: true, retryAfterSeconds: 0 });
});

test("the first failure starts a window", () => {
  const s = afterFailure(null, 5, T0);
  assert.equal(s.count, 1);
  assert.equal(s.windowStart.getTime(), T0.getTime());
  assert.equal(s.blockedUntil, undefined);
});

test("the 5th failure is allowed to be attempted, the 6th is refused with 60 seconds", () => {
  let state: State = null;
  for (let attempt = 1; attempt <= 5; attempt++) {
    assert.equal(throttleDecision(state, 5, at(attempt)).allowed, true, `attempt ${attempt}`);
    state = afterFailure(state, 5, at(attempt));
  }
  assert.equal(state!.count, 5);
  assert.deepEqual(throttleDecision(state, 5, at(10)), { allowed: false, retryAfterSeconds: 60 });
});

test("each further refused attempt doubles the recorded block up to 3600", () => {
  let state: State = null;
  for (let i = 0; i < 5; i++) state = afterFailure(state, 5, T0);
  assert.equal(state!.blockedUntil, undefined);
  const blocks: number[] = [];
  for (let i = 0; i < 9; i++) {
    state = afterFailure(state, 5, T0);
    blocks.push((state.blockedUntil!.getTime() - T0.getTime()) / 1000);
  }
  assert.deepEqual(blocks, [60, 120, 240, 480, 960, 1920, 3600, 3600, 3600]);
});

test("while blocked, the answer is the time left, rounded up", () => {
  let state: State = null;
  for (let i = 0; i < 6; i++) state = afterFailure(state, 5, T0);
  assert.equal(state!.blockedUntil!.getTime(), at(60_000).getTime());
  assert.deepEqual(throttleDecision(state, 5, at(30_000)), { allowed: false, retryAfterSeconds: 30 });
  assert.deepEqual(throttleDecision(state, 5, at(59_001)), { allowed: false, retryAfterSeconds: 1 });
});

test("after the block ends inside the window, the next wait is the doubled one", () => {
  let state: State = null;
  for (let i = 0; i < 6; i++) state = afterFailure(state, 5, T0);
  assert.deepEqual(throttleDecision(state, 5, at(60_000)), { allowed: false, retryAfterSeconds: 120 });
});

test("a window older than 15 minutes with no active block starts fresh", () => {
  let state: State = null;
  for (let i = 0; i < 5; i++) state = afterFailure(state, 5, T0);
  const later = at(WINDOW_MS);
  assert.deepEqual(throttleDecision(state, 5, later), { allowed: true, retryAfterSeconds: 0 });
  const fresh = afterFailure(state, 5, later);
  assert.equal(fresh.count, 1);
  assert.equal(fresh.windowStart.getTime(), later.getTime());
  assert.equal(fresh.blockedUntil, undefined);
});

test("one millisecond short of the window end is still the same window", () => {
  let state: State = null;
  for (let i = 0; i < 5; i++) state = afterFailure(state, 5, T0);
  assert.equal(throttleDecision(state, 5, at(WINDOW_MS - 1)).allowed, false);
});

test("an active block outlives the window", () => {
  let state: State = null;
  for (let i = 0; i < 12; i++) state = afterFailure(state, 5, at(WINDOW_MS - 1));
  assert.ok(state!.blockedUntil!.getTime() > at(WINDOW_MS + 60_000).getTime());
  assert.equal(throttleDecision(state, 5, at(WINDOW_MS + 1000)).allowed, false);
});

test("expiresAt is later than the window end and than blockedUntil", () => {
  let state: State = null;
  for (let i = 0; i < 20; i++) {
    const next = afterFailure(state, 5, T0);
    assert.ok(next.expiresAt.getTime() > next.windowStart.getTime() + WINDOW_MS);
    if (next.blockedUntil) assert.ok(next.expiresAt.getTime() > next.blockedUntil.getTime());
    state = next;
  }
});

test("the limit is a parameter", () => {
  let state: State = null;
  for (let i = 0; i < 20; i++) {
    assert.equal(throttleDecision(state, ADDRESS_LIMIT, T0).allowed, true);
    state = afterFailure(state, ADDRESS_LIMIT, T0);
  }
  assert.deepEqual(throttleDecision(state, ADDRESS_LIMIT, T0), { allowed: false, retryAfterSeconds: 60 });
});
