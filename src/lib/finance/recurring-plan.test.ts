import { test } from "node:test";
import assert from "node:assert/strict";
import { cadenceLabel, occurrencesPerYear, recurringPlan } from "./recurring-plan";
import type { RecurrenceRule, Transaction } from "@/types/finance/transaction";

const TODAY = "2026-11-17";

test("occurrencesPerYear follows the frequency and its interval", () => {
  const per = (rule: Partial<RecurrenceRule>) => occurrencesPerYear({ frequency: "monthly", ...rule });
  assert.equal(per({ frequency: "weekly" }), 52);
  assert.equal(per({ frequency: "weekly", interval: 4 }), 13);
  assert.equal(per({ frequency: "biweekly", interval: 3 }), 26);
  assert.equal(per({ frequency: "semi_monthly" }), 24);
  assert.equal(per({ frequency: "semi_monthly", daysOfMonth: [1, 10, 20] }), 36);
  assert.equal(per({ frequency: "monthly" }), 12);
  assert.equal(per({ frequency: "monthly", interval: 3 }), 4);
  assert.equal(per({ frequency: "annually" }), 1);
  assert.equal(per({ frequency: "daily" }), 365);
  assert.equal(per({ frequency: "custom", interval: 10 }), 36.5);
});

let n = 0;
const tx = (over: Partial<Transaction> & { rule?: Partial<RecurrenceRule> }): Transaction => {
  const { rule, ...rest } = over;
  return {
    _id: `t${++n}`,
    amount: 1000,
    date: "2026-01-01",
    description: "x",
    accountId: "a",
    type: "debit",
    isRecurring: true,
    recurrenceRule: { frequency: "monthly", startDate: "2026-01-01T00:00:00.000Z", ...rule },
    categoryTags: [],
    createdAt: "",
    updatedAt: "",
    ...rest,
  };
};

test("recurringPlan groups by type, spreads amounts over a week and a month, and totals the active rows", () => {
  const salary = tx({ description: "Salary", type: "credit", amount: 200000, rule: { frequency: "biweekly" } });
  const rent = tx({ description: "Rent", amount: 145000 });
  const gym = tx({ description: "Gym", amount: 2600, rule: { frequency: "weekly" } });
  const loan = tx({ description: "Loan payment", type: "transfer", toAccountId: "b", amount: 30000 });
  const once = tx({ description: "Shoes", isRecurring: false, recurrenceRule: undefined });
  const plan = recurringPlan([gym, loan, once, rent, salary], TODAY, { datasheet: [salary._id, rent._id], paymentPlan: [loan._id] });

  assert.deepEqual(plan.income.map((r) => [r.tx.description, r.amount, r.perWeek, r.perMonth, r.managedBy]), [
    ["Salary", 200000, 100000, 433333, "datasheet"],
  ]);
  // Largest first
  assert.deepEqual(plan.bills.map((r) => [r.tx.description, r.perWeek, r.perMonth, r.managedBy]), [
    ["Rent", 33462, 145000, "datasheet"],
    ["Gym", 2600, 11267, null],
  ]);
  assert.deepEqual(plan.transfers.map((r) => [r.tx.description, r.managedBy]), [["Loan payment", "payment-plan"]]);
  assert.deepEqual(plan.totals, {
    income: { perWeek: 100000, perMonth: 433333 },
    bills: { perWeek: 36062, perMonth: 156267 },
    transfers: { perWeek: 6923, perMonth: 30000 },
    left: { perWeek: 57015, perMonth: 247066 },
  });
});

test("a row shows today's amount, every dated change, and the next one", () => {
  const plain = tx({ description: "Plain", amount: 1500, rule: { startDate: "2026-10-05T00:00:00.000Z" } });
  const stepped = tx({
    description: "Stepped",
    amount: 1800,
    rule: { startDate: "2026-10-05T00:00:00.000Z" },
    amountSchedule: [
      { effectiveDate: "2027-03-05T00:00:00.000Z", amount: 2250 },
      { effectiveDate: "2026-10-05T00:00:00.000Z", amount: 1500 },
      { effectiveDate: "2026-11-05T00:00:00.000Z", amount: 1800 },
    ],
  });
  const [a, b] = recurringPlan([plain, stepped], TODAY, { datasheet: [], paymentPlan: [] }).bills;
  assert.deepEqual([a.tx.description, a.amount, a.next], ["Stepped", 1800, { effectiveDate: "2027-03-05", amount: 2250 }]);
  assert.deepEqual(a.changes, [
    { effectiveDate: "2026-10-05", amount: 1500 },
    { effectiveDate: "2026-11-05", amount: 1800 },
    { effectiveDate: "2027-03-05", amount: 2250 },
  ]);
  assert.deepEqual([b.tx.description, b.amount, b.next, b.changes], ["Plain", 1500, null, [{ effectiveDate: "2026-10-05", amount: 1500 }]]);
});

test("upcoming and ended series are listed after the active ones and left out of the totals", () => {
  const active = tx({ description: "Active", amount: 1000 });
  const upcoming = tx({ description: "Upcoming", amount: 90000, rule: { startDate: "2027-02-01T00:00:00.000Z" } });
  const ended = tx({ description: "Ended", amount: 50000, rule: { endDate: "2026-11-16T00:00:00.000Z" } });
  const lastDay = tx({ description: "Ends today", amount: 400, rule: { endDate: "2026-11-17T00:00:00.000Z" } });
  const plan = recurringPlan([ended, upcoming, lastDay, active], TODAY, { datasheet: [], paymentPlan: [] });
  assert.deepEqual(plan.bills.map((r) => [r.tx.description, r.state]), [
    ["Active", "active"],
    ["Ends today", "active"],
    ["Upcoming", "upcoming"],
    ["Ended", "ended"],
  ]);
  assert.equal(plan.bills[2].amount, 90000);
  assert.deepEqual(plan.totals.bills, { perWeek: 323, perMonth: 1400 });
});

test("cadenceLabel says a rule in words", () => {
  const say = (rule: Partial<RecurrenceRule>) => cadenceLabel({ frequency: "monthly", ...rule });
  assert.equal(say({ dayOfMonth: 5 }), "Monthly on the 5th");
  assert.equal(say({ dayOfMonth: 22 }), "Monthly on the 22nd");
  assert.equal(say({ dayOfMonth: 11 }), "Monthly on the 11th");
  assert.equal(say({}), "Monthly");
  assert.equal(say({ interval: 3 }), "Every 3 months");
  assert.equal(say({ frequency: "weekly", dayOfWeek: 5 }), "Weekly on Friday");
  assert.equal(say({ frequency: "weekly", interval: 4 }), "Every 4 weeks");
  assert.equal(say({ frequency: "biweekly", dayOfWeek: 5 }), "Every 2 weeks on Friday");
  assert.equal(say({ frequency: "semi_monthly", daysOfMonth: [1, 15] }), "Twice a month (1st, 15th)");
  assert.equal(say({ frequency: "semi_monthly", daysOfMonth: [1, 10, 23] }), "3 times a month (1st, 10th, 23rd)");
  assert.equal(say({ frequency: "annually" }), "Yearly");
  assert.equal(say({ frequency: "daily" }), "Daily");
  assert.equal(say({ frequency: "custom", interval: 10 }), "Every 10 days");
});
