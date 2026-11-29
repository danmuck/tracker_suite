import { test } from "node:test";
import assert from "node:assert/strict";
import type { Goal } from "@/types/finance/goal";
import { firstReached, goalKind, goalProgress, goalStatus, isReached } from "./goals";

const goal = (over: Partial<Goal>): Goal => ({
  _id: "g1", name: "Goal", accountId: "a1", kind: "save", targetCents: 10000, startCents: 2000,
  startDate: "2026-11-01", targetDate: null, createdAt: "", updatedAt: "", ...over,
});
const payoff = (over: Partial<Goal> = {}) => goal({ kind: "payoff", targetCents: 0, startCents: 8000, ...over });

test("goalKind: bank accounts save, cards and loans pay off", () => {
  assert.deepEqual([goalKind("bank"), goalKind("credit_card"), goalKind("debt")], ["save", "payoff", "payoff"]);
});

test("isReached: save at or above the target; payoff at or below nothing owed", () => {
  assert.deepEqual([isReached(goal({}), 9999), isReached(goal({}), 10000), isReached(goal({}), 12000)], [false, true, true]);
  assert.deepEqual([isReached(payoff(), 1), isReached(payoff(), 0), isReached(payoff(), -500)], [false, true, true]);
});

test("goalProgress: from the starting balance toward the target, clamped", () => {
  const save = (balance: number, over: Partial<Goal> = {}) => goalProgress(goal(over), balance);
  assert.deepEqual([save(6000), save(2000), save(500), save(10000), save(15000)], [0.5, 0, 0, 1, 1]);
  // Started at or past the target: nothing left to measure
  assert.equal(save(12000, { startCents: 12000 }), 1);
  const owed = (balance: number, over: Partial<Goal> = {}) => goalProgress(payoff(over), balance);
  assert.deepEqual([owed(2000), owed(8000), owed(9500), owed(0), owed(-100)], [0.75, 0, 0, 1, 1]);
  assert.equal(owed(0, { startCents: 0 }), 1);
});

test("firstReached: the first day whose end-of-day balance meets the target", () => {
  const days = [
    { date: "2026-12-01", balances: { a1: 4000, a2: 9000 } },
    { date: "2026-12-02", balances: { a1: 10000, a2: 5000 } },
    { date: "2026-12-03", balances: { a1: 8000, a2: 0 } },
    { date: "2026-12-04", balances: { a1: 11000, a2: 0 } },
  ];
  assert.equal(firstReached(goal({}), days), "2026-12-02");
  assert.equal(firstReached(goal({ targetCents: 20000 }), days), null);
  assert.equal(firstReached(payoff({ accountId: "a2" }), days), "2026-12-03");
  // An account the projection leaves out (archived) has no date
  assert.equal(firstReached(goal({ accountId: "gone" }), days), null);
  assert.equal(firstReached(payoff({ accountId: "gone" }), days), null);
  assert.equal(firstReached(goal({}), []), null);
});

test("goalStatus: a reached goal has no date and no lateness", () => {
  const s = goalStatus(goal({ targetDate: "2026-01-01" }), 10000, "2027-01-01");
  assert.deepEqual(s, { currentCents: 10000, progress: 1, reached: true, reachedOn: null, onTrack: null, lateDays: null });
});

test("goalStatus: on track, late by whole days, or never", () => {
  const dated = goal({ targetDate: "2027-06-01" });
  assert.deepEqual(goalStatus(dated, 6000, "2027-05-20"), { currentCents: 6000, progress: 0.5, reached: false, reachedOn: "2027-05-20", onTrack: true, lateDays: null });
  assert.deepEqual(goalStatus(dated, 6000, "2027-06-01").onTrack, true);
  const late = goalStatus(dated, 6000, "2027-06-11");
  assert.deepEqual([late.onTrack, late.lateDays], [false, 10]);
  const never = goalStatus(dated, 6000, null);
  assert.deepEqual([never.reachedOn, never.onTrack, never.lateDays], [null, false, null]);
  const open = goalStatus(goal({}), 6000, "2027-05-20");
  assert.deepEqual([open.reachedOn, open.onTrack, open.lateDays], ["2027-05-20", null, null]);
});

test("goalStatus: a goal that dipped below its target shows a projected date again", () => {
  const s = goalStatus(goal({}), 9000, "2027-02-01");
  assert.deepEqual([s.reached, s.reachedOn], [false, "2027-02-01"]);
});
