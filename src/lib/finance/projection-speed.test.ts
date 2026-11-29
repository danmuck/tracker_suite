import { test } from "node:test";
import assert from "node:assert/strict";
import { buildProjection } from "./projection-engine";

const id = (s: string) => ({ toString: () => s });
const TODAY = "2030-01-01";

const accounts = [
  { _id: id("bank"), type: "bank", balance: 5_000_000, isArchived: false },
  { _id: id("save"), type: "bank", balance: 100_000, isArchived: false },
  { _id: id("card"), type: "credit_card", balance: 50_000, creditLimit: 1_000_000, apr: 0.2, isArchived: false },
  { _id: id("loan"), type: "debt", balance: 2_000_000, apr: 0.06, isArchived: false },
];

/** 60 monthly rules: income, spending on the card, transfers to savings and to the loan */
const rules = Array.from({ length: 60 }, (_, i) => {
  const kind = i % 4;
  return {
    _id: id(`r${i}`),
    amount: 1_000 + i * 37,
    date: new Date("2029-12-01"),
    description: `rule ${i}`,
    accountId: id(kind === 1 ? "card" : "bank"),
    toAccountId: kind === 2 ? id("save") : kind === 3 ? id("loan") : undefined,
    type: kind === 0 ? "credit" : kind === 1 ? "debit" : "transfer",
    isRecurring: true,
    recurrenceRule: { frequency: "monthly", dayOfMonth: 1 + (i % 28), startDate: new Date("2029-12-01") },
    categoryTags: [],
    balanceApplied: true,
  };
});

test("a ten-year daily projection with 60 recurring rules stays affordable", () => {
  const started = performance.now();
  const result = buildProjection({
    accounts: accounts as never,
    transactions: rules as never,
    startDate: new Date(TODAY),
    endDate: new Date("2039-12-31"),
    today: TODAY,
  });
  const ms = performance.now() - started;
  assert.equal(result.timeline.length, 3652);
  assert.ok(result.timeline.reduce((n, d) => n + d.transactions.length, 0) > 6000);
  // Generous: the point is to catch a return to work that grows with days × entries
  assert.ok(ms < 1000, `took ${Math.round(ms)} ms`);
  console.log(`ten-year projection: ${Math.round(ms)} ms`);
});
