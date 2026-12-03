import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatch } from "@/lib/data/dispatch";
import type { SummaryResult } from "@/types/finance/summary";
import { accounts, transactions, type AccountDoc } from "./docs";
import { financeRoutes } from "./routes";
import { interleavingStore, NOW, setup } from "./test-helpers";

// Today is Tuesday 17 Nov 2026 (NOW) unless a test moves the clock
let t = setup();
test.beforeEach(() => { t = setup(); });
const tx = () => transactions(t.store);
const at = (day: string) => new Date(`${day}T15:00:00.000Z`);
const iso = (day: string) => `${day}T00:00:00.000Z`;
const acct = async (body: object) => (await t.call("POST", "/api/accounts", body)).body as AccountDoc;
const balances = async () => Object.fromEntries((await accounts(t.store).find({ isCash: { $ne: true } })).map((a) => [a.name, a.balance]));
/** Any read that runs the catch-up */
const load = async () => assert.equal((await t.call("GET", "/api/accounts")).status, 200);
const marker = async (id: string) => (await tx().findById(id))!.postedThrough;
/** The items are first seen the day before, so the ones due today are posted today */
async function seenYesterday() {
  t.setNow(at("2026-11-16"));
  await load();
  t.setNow(NOW);
}

/** A stored recurring transaction; monthly on `day`'s day of the month unless `rule` says otherwise */
function recurring(fields: { amount: number; accountId: string; type: "credit" | "debit" | "transfer"; toAccountId?: string; start: string; rule?: object; amountSchedule?: object[] }) {
  const { start, rule, ...rest } = fields;
  return tx().insert({
    date: iso(start), description: "r", isRecurring: true, categoryTags: [], balanceApplied: false, ...rest,
    recurrenceRule: { frequency: "monthly", interval: 1, startDate: iso(start), endDate: null, dayOfMonth: Number(start.slice(8)), daysOfMonth: [], ...rule },
  } as never);
}

test("a recurring bill seen for the first time backfills nothing, then posts on its due date, once", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1350 });
  const rent = await recurring({ amount: 87500, accountId: bank._id, type: "debit", start: "2025-08-01" });

  await load();
  // Sixteen past rents are taken as already in the balance; posting starts tomorrow
  assert.deepEqual(await balances(), { Bank: 135000 });
  assert.equal(await marker(rent._id), iso("2026-11-17"));

  t.setNow(at("2026-11-30"));
  await load();
  assert.deepEqual(await balances(), { Bank: 135000 });

  t.setNow(at("2026-12-01"));
  await load();
  assert.deepEqual(await balances(), { Bank: 47500 });
  assert.equal(await marker(rent._id), iso("2026-12-01"));

  // A second read the same day writes nothing
  const before = [t.writes("accounts"), t.writes("transactions")];
  await load();
  assert.deepEqual([t.writes("accounts"), t.writes("transactions")], before);
  assert.deepEqual(await balances(), { Bank: 47500 });
});

test("an occurrence due on the day the item is first seen is taken as already in the balance", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 100 });
  const pay = await recurring({ amount: 25000, accountId: bank._id, type: "credit", start: "2026-01-17" });
  await load();
  assert.deepEqual(await balances(), { Bank: 10000 });
  assert.equal(await marker(pay._id), iso("2026-11-17"));
  t.setNow(at("2026-12-17"));
  await load();
  assert.deepEqual(await balances(), { Bank: 35000 });
});

test("days with no visit are caught up, each occurrence at the amount in force on its date", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  // Weekly on Friday: $10 until the step to $15 on 1 Dec
  const sub = await recurring({ amount: 1000, accountId: bank._id, type: "debit", start: "2026-11-06",
    rule: { frequency: "weekly", dayOfWeek: 5, dayOfMonth: undefined },
    amountSchedule: [{ effectiveDate: iso("2026-11-06"), amount: 1000 }, { effectiveDate: iso("2026-12-01"), amount: 1500 }] });
  await load();
  assert.deepEqual(await balances(), { Bank: 100000 });

  // Next visit is 8 Dec: Fridays 20 Nov, 27 Nov ($10 each) and 4 Dec ($15)
  t.setNow(at("2026-12-08"));
  await load();
  assert.deepEqual(await balances(), { Bank: 96500 });
  assert.equal(await marker(sub._id), iso("2026-12-04"));
});

test("each kind moves the balance its own way; payments stop at what is owed", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  const savings = await acct({ name: "Savings", type: "bank", balance: 0 });
  const card = await acct({ name: "Card", type: "credit_card", balance: 100 });
  const loan = await acct({ name: "Loan", type: "debt", balance: 40 });
  const day = "2026-11-17";
  await recurring({ amount: 200000, accountId: bank._id, type: "credit", start: day }); // salary
  await recurring({ amount: 30000, accountId: bank._id, type: "transfer", toAccountId: savings._id, start: day });
  await recurring({ amount: 2500, accountId: card._id, type: "debit", start: day }); // a subscription on the card
  await recurring({ amount: 50000, accountId: bank._id, type: "transfer", toAccountId: card._id, start: day }); // owes 100 + 25
  await recurring({ amount: 6000, accountId: loan._id, type: "credit", start: day }); // owes 40
  await seenYesterday();
  await load();
  assert.deepEqual(await balances(), { Bank: 100000 + 200000 - 30000 - 12500, Savings: 30000, Card: 0, Loan: 0 });
});

test("a bill is posted in full even when the bank balance does not cover it", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 100 });
  await recurring({ amount: 87500, accountId: bank._id, type: "debit", start: "2026-11-17" });
  await seenYesterday();
  await load();
  assert.deepEqual(await balances(), { Bank: -77500 });
});

test("a recurring charge on a card is posted before the card's payment plan pays", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  const card = await acct({ name: "Card", type: "credit_card", balance: 0 });
  const plan = await recurring({ amount: 5000, accountId: bank._id, type: "transfer", toAccountId: card._id, start: "2026-11-17" });
  await accounts(t.store).updateById(card._id, { $set: { paymentTransactionId: plan._id } });
  await recurring({ amount: 3000, accountId: card._id, type: "debit", start: "2026-11-17" });
  await seenYesterday();
  await load();
  // The charge (card 0 + 30), then the plan pays min(50, 30)
  assert.deepEqual(await balances(), { Bank: 97000, Card: 0 });
});

test("an item on an archived account is processed without moving money", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  const old = await acct({ name: "Old", type: "bank", balance: 50 });
  const move = await recurring({ amount: 1000, accountId: bank._id, type: "transfer", toAccountId: old._id, start: "2026-11-17" });
  await accounts(t.store).updateById(old._id, { $set: { isArchived: true } });
  await seenYesterday();
  await load();
  assert.deepEqual(await balances(), { Bank: 100000, Old: 5000 });
  assert.equal(await marker(move._id), iso("2026-11-17"));
});

test("two interleaved reads post a due occurrence once", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  await recurring({ amount: 87500, accountId: bank._id, type: "debit", start: "2026-11-17" });
  await seenYesterday();
  const racing = interleavingStore(t.store);
  const results = await Promise.all([
    dispatch(financeRoutes, racing, "GET", "/api/accounts", undefined, NOW),
    dispatch(financeRoutes, racing, "GET", "/api/summary?view=monthly", undefined, NOW),
  ]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.deepEqual(await balances(), { Bank: 12500 });
});

test("a failed balance write gives the occurrence back, and the next read posts it", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  const rent = await recurring({ amount: 87500, accountId: bank._id, type: "debit", start: "2026-11-17" });
  await seenYesterday();
  let fail = true;
  const faulty = interleavingStore(t.store, (name, method) => {
    if (fail && name === "accounts" && method === "batchUpdate") throw new Error("down");
  });
  assert.equal((await dispatch(financeRoutes, faulty, "GET", "/api/accounts", undefined, NOW)).status, 500);
  assert.deepEqual(await balances(), { Bank: 100000 });
  assert.equal(await marker(rent._id), iso("2026-11-16"));
  fail = false;
  await load();
  assert.deepEqual(await balances(), { Bank: 12500 });
});

const month = async (date: string) => ((await t.call("GET", `/api/summary?view=monthly&date=${date}`)).body as { data: SummaryResult }).data;

test("the calendar subtracts a bill until it is posted, and then shows the stored balance", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1350 });
  await recurring({ amount: 87500, accountId: bank._id, type: "debit", start: "2025-08-01" });
  const dec = async (day: string) => (await month("2026-12-01")).days!.find((d) => d.date === day)!.balances[bank._id];

  t.setNow(at("2026-11-30"));
  assert.equal(await dec("2026-12-05"), 47500); // still to come: 1,350 less rent
  t.setNow(at("2026-12-01"));
  assert.equal(await dec("2026-12-05"), 47500); // posted: the stored balance is now 475
  assert.deepEqual(await balances(), { Bank: 47500 });
  t.setNow(at("2026-12-02"));
  assert.equal(await dec("2026-12-01"), 47500);
  assert.equal(await dec("2026-12-05"), 47500);
});

test("an earlier month is worked back through what was applied after it", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1350 });
  await recurring({ amount: 87500, accountId: bank._id, type: "debit", start: "2025-08-01" });
  await load(); // first seen on 17 Nov
  t.setNow(at("2026-12-03"));
  // A one-off purchase on 2 Dec as well as the rent posted on 1 Dec
  assert.equal((await t.call("POST", "/api/transactions", { amount: 20, date: "2026-12-02", description: "shoes", accountId: bank._id, type: "debit", categoryTags: [] })).status, 201);
  const nov = (await month("2026-11-15")).days!;
  assert.deepEqual(await balances(), { Bank: 45500 });
  assert.equal(nov.find((d) => d.date === "2026-11-30")!.balances[bank._id], 135000);
  assert.equal(nov.find((d) => d.date === "2026-11-17")!.balances[bank._id], 135000);
  assert.equal(nov.flatMap((d) => d.transactions).length, 1); // November's rent only; nothing from December
});
