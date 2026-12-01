import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OVERALL_SCOPE,
  hasAnyLimit,
  isDay,
  limitFor,
  normalizeSteps,
  parseWeek,
  shiftDay,
  stepFor,
  weekBudget,
  weekDays,
  weekStartOf,
  weeklyNetOn,
} from "./weekly-budget";
import { DEFAULT_PROFILE } from "./finance-profile";
import type { FinanceProfileData } from "@/types/finance/datasheet";
import type { ProjectedTransaction } from "@/types/finance/projection";

const amount = (from: string, cents: number | null) => ({ from, cents, percent: null });
const share = (from: string, percent: number) => ({ from, cents: null, percent });

test("weeks run Sunday to Saturday", () => {
  // 17 Nov 2026 is a Tuesday
  assert.equal(weekStartOf("2026-11-17"), "2026-11-15");
  assert.equal(weekStartOf("2026-11-15"), "2026-11-15");
  assert.equal(weekStartOf("2026-11-21"), "2026-11-15");
  // Across a month and a year
  assert.equal(weekStartOf("2027-01-01"), "2026-12-27");
  assert.deepEqual(weekDays("2026-11-29"), ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
  assert.equal(shiftDay("2026-11-15", -7), "2026-11-08");
  // The clocks change on 1 Nov 2026 in New York; a week is still seven days
  assert.equal(shiftDay("2026-10-25", 7), "2026-11-01");
  assert.equal(shiftDay("2026-11-01", 7), "2026-11-08");
});

test("isDay and parseWeek accept only real days", () => {
  assert.equal(isDay("2026-11-17"), true);
  for (const bad of ["2026-02-30", "2026-13-01", "2026-1-1", "", "tomorrow"]) assert.equal(isDay(bad), false, bad);
  assert.equal(parseWeek("2026-11-25", "2026-11-17"), "2026-11-22");
  assert.equal(parseWeek("2026-02-30", "2026-11-17"), "2026-11-15");
  assert.equal(parseWeek(null, "2026-11-17"), "2026-11-15");
});

test("normalizeSteps moves each change to its Sunday, keeps the later of two in a week, and sorts", () => {
  assert.deepEqual(
    normalizeSteps([amount("2026-12-02", 20000), amount("2026-11-17", 10000), share("2026-11-19", 0.1)]),
    [share("2026-11-15", 0.1), amount("2026-11-29", 20000)]
  );
  // An amount and a percent together: the amount is kept
  assert.deepEqual(normalizeSteps([{ from: "2026-11-15", cents: 5000, percent: 0.2 }]), [amount("2026-11-15", 5000)]);
  assert.equal(hasAnyLimit([amount("2026-11-15", null)]), false);
  assert.equal(hasAnyLimit([amount("2026-11-15", null), share("2026-11-22", 0.1)]), true);
});

test("a week takes the latest change not after it", () => {
  const limit = { steps: [amount("2026-11-01", 10000), amount("2026-11-15", 15000), amount("2026-12-06", null)] };
  assert.equal(stepFor(limit, "2026-10-25"), null);
  assert.deepEqual(limitFor(limit, "2026-10-25", null), { cents: null, percent: null, needsPay: false });
  assert.equal(limitFor(limit, "2026-11-08", null).cents, 10000);
  assert.equal(limitFor(limit, "2026-11-15", null).cents, 15000);
  assert.equal(limitFor(limit, "2026-11-29", null).cents, 15000);
  // Ended from 6 Dec on
  assert.deepEqual(limitFor(limit, "2026-12-06", 100000), { cents: null, percent: null, needsPay: false });
});

test("a percent limit follows take-home pay, and says so when there is none", () => {
  const limit = { steps: [share("2026-11-01", 0.15)] };
  assert.deepEqual(limitFor(limit, "2026-11-15", 120000), { cents: 18000, percent: 0.15, needsPay: false });
  assert.deepEqual(limitFor(limit, "2026-11-15", 133333), { cents: 20000, percent: 0.15, needsPay: false });
  assert.deepEqual(limitFor(limit, "2026-11-15", null), { cents: null, percent: 0.15, needsPay: true });
});

test("weeklyNetOn rises with a raise and is null before any salary", () => {
  const profile: FinanceProfileData = {
    ...DEFAULT_PROFILE,
    salarySteps: [
      { effectiveDate: "2026-06-01", annualGross: 6_000_000 },
      { effectiveDate: "2027-01-01", annualGross: 7_500_000 },
    ],
    retirementSteps: [],
    healthSteps: [],
    rentSteps: [],
    whatIfSalaries: [],
  };
  assert.equal(weeklyNetOn(profile, "2026-05-31", 26), null);
  const before = weeklyNetOn(profile, "2026-11-15", 26)!;
  const after = weeklyNetOn(profile, "2027-01-03", 26)!;
  assert.ok(before > 0 && before < 6_000_000 / 52, `net ${before} is below gross`);
  assert.ok(after > before, `${after} > ${before}`);
});

const tx = (over: Partial<ProjectedTransaction>): ProjectedTransaction => ({
  date: "2026-11-17",
  amount: 1000,
  description: "x",
  accountId: "a",
  type: "debit",
  categoryTags: [],
  isProjected: false,
  sourceTransactionId: "t",
  ...over,
});

test("weekBudget counts one-off purchases against the limits and keeps recurring bills apart", () => {
  const days = [
    { date: "2026-11-14", transactions: [tx({ amount: 99999, categoryTags: ["groceries"] })] }, // the week before
    {
      date: "2026-11-15",
      transactions: [
        tx({ amount: 4000, categoryTags: ["Groceries"] }),
        tx({ amount: 145000, categoryTags: ["bills"], isRecurring: true }), // rent
        tx({ amount: 5000, type: "transfer" }),
        tx({ amount: 9000, type: "credit" }),
        tx({ amount: 700, sourceTransactionId: undefined }), // the engine's interest line
      ],
    },
    { date: "2026-11-17", transactions: [tx({ amount: 2500, categoryTags: ["dining", "fun"] }), tx({ amount: 600 })] },
    {
      date: "2026-11-20",
      transactions: [
        tx({ amount: 1000, originalAmount: 3000, categoryTags: ["groceries"], isProjected: true }),
        tx({ amount: 1500, categoryTags: ["subscriptions"], isRecurring: true, isProjected: true }),
      ],
    },
    { date: "2026-11-22", transactions: [tx({ amount: 88888 })] }, // the week after
  ];
  const limits = [
    { scope: OVERALL_SCOPE, steps: [amount("2026-11-01", 15000)] },
    { scope: "groceries", steps: [amount("2026-11-01", 6000)] },
    { scope: "fun", steps: [share("2026-11-01", 0.01)] },
    { scope: "travel", steps: [amount("2026-11-22", 5000)] }, // starts next week
  ];
  const week = weekBudget(limits, days, "2026-11-15", "2026-11-17", 120000);

  assert.deepEqual([week.weekStart, week.weekEnd], ["2026-11-15", "2026-11-21"]);
  // 4000 + 2500 + 600 spent; 3000 (the planned amount) expected
  assert.deepEqual(week.overall, { scope: OVERALL_SCOPE, limit: 15000, percent: null, needsPay: false, spent: 7100, expected: 3000, left: 4900 });
  assert.deepEqual(week.rows, [
    { scope: "fun", limit: 1200, percent: 0.01, needsPay: false, spent: 2500, expected: 0, left: -1300 },
    { scope: "groceries", limit: 6000, percent: null, needsPay: false, spent: 4000, expected: 3000, left: -1000 },
  ]);
  assert.deepEqual(week.unlimited, [
    { tag: "dining", spent: 2500, expected: 0 },
    { tag: "other", spent: 600, expected: 0 },
  ]);
  assert.deepEqual(week.recurring, { spent: 145000, expected: 1500 });
  assert.equal(week.overlaps, true);
});

test("weekBudget without limits still totals the week, and flags a percent it cannot work out", () => {
  const days = [{ date: "2026-11-16", transactions: [tx({ amount: 1200, categoryTags: ["fun"] })] }];
  const none = weekBudget([], days, "2026-11-15", "2026-11-17", null);
  assert.deepEqual(none.overall, { scope: OVERALL_SCOPE, limit: null, percent: null, needsPay: false, spent: 1200, expected: 0, left: null });
  assert.deepEqual(none.rows, []);
  assert.equal(none.overlaps, false);

  const unknown = weekBudget([{ scope: OVERALL_SCOPE, steps: [share("2026-11-01", 0.2)] }], days, "2026-11-15", "2026-11-17", null);
  assert.deepEqual(unknown.overall, { scope: OVERALL_SCOPE, limit: null, percent: 0.2, needsPay: true, spent: 1200, expected: 0, left: null });
});
