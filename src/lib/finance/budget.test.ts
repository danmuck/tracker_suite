import { test } from "node:test";
import assert from "node:assert/strict";
import type { Budget, BudgetTarget } from "@/types/finance/budget";
import type { ProjectedTransaction } from "@/types/finance/projection";
import { budgetMonth, hasAnyTarget, spendingByMonth, targetFor, withTarget } from "./budget";

const TARGETS: BudgetTarget[] = [
  { from: "2026-03", cents: 5000 },
  { from: "2026-06", cents: null },
  { from: "2026-09", cents: 8000 },
];

test("targetFor: the latest change not after the month; none or null means not budgeted", () => {
  const at = (month: string) => targetFor({ targets: TARGETS }, month);
  assert.deepEqual(
    [at("2026-02"), at("2026-03"), at("2026-05"), at("2026-06"), at("2026-08"), at("2026-09"), at("2027-01")],
    [null, 5000, 5000, null, null, 8000, 8000]
  );
  assert.equal(targetFor({ targets: [] }, "2026-03"), null);
});

test("withTarget: replaces the same month, drops later changes, leaves earlier ones", () => {
  assert.deepEqual(withTarget(TARGETS, "2026-05", 6000), [
    { from: "2026-03", cents: 5000 },
    { from: "2026-05", cents: 6000 },
  ]);
  assert.deepEqual(withTarget(TARGETS, "2026-03", 7000), [{ from: "2026-03", cents: 7000 }]);
  assert.deepEqual(withTarget(TARGETS, "2026-12", null), [...TARGETS, { from: "2026-12", cents: null }]);
  assert.deepEqual(withTarget([], "2026-01", 100), [{ from: "2026-01", cents: 100 }]);
  // The input is not changed
  assert.equal(TARGETS.length, 3);
});

test("hasAnyTarget: only entries with a number count", () => {
  assert.equal(hasAnyTarget([{ from: "2026-03", cents: null }]), false);
  assert.equal(hasAnyTarget([]), false);
  assert.equal(hasAnyTarget(TARGETS), true);
});

let seq = 0;
function tx(date: string, amount: number, categoryTags: string[], extra: Partial<ProjectedTransaction> = {}): ProjectedTransaction {
  seq += 1;
  return {
    date, amount, categoryTags, description: `t${seq}`, accountId: "a1", type: "debit",
    isProjected: false, sourceTransactionId: `s${seq}`, ...extra,
  };
}
function days(list: ProjectedTransaction[]) {
  const byDate = new Map<string, ProjectedTransaction[]>();
  for (const t of list) byDate.set(t.date, [...(byDate.get(t.date) ?? []), t]);
  return [...byDate].map(([date, transactions]) => ({ date, transactions }));
}
const budget = (category: string, targets: BudgetTarget[]): Budget => ({ _id: category, category, targets, createdAt: "", updatedAt: "" });

test("budgetMonth: rows, totals, unbudgeted spending and what is left out", () => {
  const budgets = [budget("fun", [{ from: "2026-11", cents: 10000 }]), budget("food", [{ from: "2026-11", cents: 30000 }])];
  const month = budgetMonth(
    budgets,
    days([
      tx("2026-11-03", 4000, ["Food"]),
      tx("2026-11-10", 2000, ["food", "fun"]),
      // Capped by the projection: the planned figure still counts as expected
      tx("2026-11-20", 0, ["fun"], { originalAmount: 5000, isProjected: true }),
      tx("2026-11-05", 1500, []),
      tx("2026-11-06", 900, ["pets"]),
      // The engine's own interest line
      tx("2026-11-30", 700, ["interest"], { sourceTransactionId: undefined, isProjected: true }),
      tx("2026-11-07", 8000, ["food"], { type: "transfer" }),
      tx("2026-11-08", 9000, ["food"], { type: "credit" }),
    ]),
    "2026-11",
    "2026-11-15"
  );
  assert.deepEqual(month.rows, [
    { category: "food", target: 30000, spent: 6000, expected: 0, left: 24000 },
    { category: "fun", target: 10000, spent: 2000, expected: 5000, left: 3000 },
  ]);
  assert.deepEqual(month.totals, { budgeted: 40000, spent: 6000, expected: 5000, left: 29000 });
  assert.deepEqual(month.unbudgeted, [
    { tag: "other", spent: 1500, expected: 0 },
    { tag: "pets", spent: 900, expected: 0 },
  ]);
  assert.deepEqual(month.unbudgetedTotal, { spent: 2400, expected: 0 });
  assert.equal(month.overlaps, true);
});

test("spendingByMonth: totals count each purchase once, tags may overlap, and it agrees with budgetMonth", () => {
  const list = days([
    tx("2026-11-03", 4000, ["Food"]),
    tx("2026-11-10", 2000, ["food", "fun"]),
    tx("2026-11-20", 0, ["fun"], { originalAmount: 5000, isProjected: true }),
    tx("2026-11-05", 1500, []),
    tx("2026-11-06", 900, ["pets"]),
    tx("2026-11-30", 700, ["interest"], { sourceTransactionId: undefined, isProjected: true }),
    tx("2026-11-07", 8000, ["food"], { type: "transfer" }),
    tx("2026-12-02", 300, ["food"]),
    tx("2026-10-31", 250, ["fun"]),
  ]);
  const months = spendingByMonth(list, "2026-11-15");
  assert.deepEqual(months, [
    { month: "2026-10", spent: 250, expected: 0, spentByTag: { fun: 250 }, expectedByTag: {} },
    { month: "2026-11", spent: 8400, expected: 5000, spentByTag: { food: 6000, fun: 2000, other: 1500, pets: 900 }, expectedByTag: { fun: 5000 } },
    { month: "2026-12", spent: 0, expected: 300, spentByTag: {}, expectedByTag: { food: 300 } },
  ]);
  const b = budgetMonth([budget("food", [{ from: "2026-11", cents: 30000 }])], list, "2026-11", "2026-11-15");
  assert.equal(b.rows[0].spent, months[1].spentByTag.food);
  assert.deepEqual(spendingByMonth([], "2026-11-15"), []);
});

test("budgetMonth: a month before the target began is not budgeted; a budgeted category with no spending still has a row", () => {
  const budgets = [budget("food", [{ from: "2026-11", cents: 30000 }])];
  const before = budgetMonth(budgets, days([tx("2026-10-03", 4000, ["food"])]), "2026-10", "2026-11-15");
  assert.deepEqual([before.rows, before.unbudgeted], [[], [{ tag: "food", spent: 4000, expected: 0 }]]);
  const empty = budgetMonth(budgets, [], "2026-12", "2026-11-15");
  assert.deepEqual(empty.rows, [{ category: "food", target: 30000, spent: 0, expected: 0, left: 30000 }]);
  assert.deepEqual([empty.unbudgeted, empty.overlaps], [[], false]);
});

test("budgetMonth: a tag repeated on one purchase counts once; a purchase with one budgeted tag leaves its other tag out of unbudgeted totals", () => {
  const budgets = [budget("food", [{ from: "2026-11", cents: 30000 }])];
  const month = budgetMonth(budgets, days([tx("2026-11-03", 1000, ["food", "FOOD", "pets"])]), "2026-11", "2026-11-15");
  assert.deepEqual(month.rows[0], { category: "food", target: 30000, spent: 1000, expected: 0, left: 29000 });
  // The tag is still listed, but the purchase is already in the budgeted total
  assert.deepEqual(month.unbudgeted, [{ tag: "pets", spent: 1000, expected: 0 }]);
  assert.deepEqual(month.unbudgetedTotal, { spent: 0, expected: 0 });
});
