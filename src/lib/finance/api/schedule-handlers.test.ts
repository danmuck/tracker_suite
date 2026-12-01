import { test } from "node:test";
import assert from "node:assert/strict";
import { accounts, profiles, transactions, type AccountDoc, type TransactionDoc } from "./docs";
import { setup } from "./test-helpers";

// The handlers' clock is 17 Nov 2026 (see test-helpers).
let t = setup();
let bank: AccountDoc;
test.beforeEach(async () => {
  t = setup();
  bank = (await t.call("POST", "/api/accounts", { name: "Bank", type: "bank", balance: 1000 })).body as AccountDoc;
});

const recurring = async (over: object = {}) =>
  (
    await t.call("POST", "/api/transactions", {
      amount: 15, date: "2026-10-05", description: "Gym", accountId: bank._id, type: "debit",
      isRecurring: true, recurrenceRule: { frequency: "monthly", startDate: "2026-10-05", dayOfMonth: 5 },
      ...over,
    })
  ).body as TransactionDoc;
const put = (id: string, entries: unknown) => t.call("PUT", `/api/transactions/${id}/schedule`, { entries });
const stored = async (id: string) => {
  const tx = (await transactions(t.store).findById(id))!;
  return { amount: tx.amount, schedule: (tx.amountSchedule ?? []).map((e) => [String(e.effectiveDate).slice(0, 10), e.amount]) };
};

test("schedule: a later change keeps the old amount until then", async () => {
  const gym = await recurring();
  const res = await put(gym._id, [{ effectiveDate: "2027-01-05", amount: 20 }]);
  assert.equal(res.status, 200);
  // The start entry holds the amount the series had; today's amount is still the old one
  assert.deepEqual(await stored(gym._id), { amount: 1500, schedule: [["2026-10-05", 1500], ["2027-01-05", 2000]] });
});

test("schedule: a change already in effect becomes today's amount", async () => {
  const gym = await recurring();
  await put(gym._id, [{ effectiveDate: "2026-11-05", amount: 18 }, { effectiveDate: "2027-03-05", amount: 22.5 }]);
  assert.deepEqual(await stored(gym._id), {
    amount: 1800,
    schedule: [["2026-10-05", 1500], ["2026-11-05", 1800], ["2027-03-05", 2250]],
  });
  // Saving the list again as it reads changes nothing
  await put(gym._id, [{ effectiveDate: "2026-10-05", amount: 15 }, { effectiveDate: "2026-11-05", amount: 18 }, { effectiveDate: "2027-03-05", amount: 22.5 }]);
  assert.equal((await stored(gym._id)).schedule.length, 3);
});

test("schedule: an entry on the start date replaces the starting amount; the later of two on one day wins", async () => {
  const gym = await recurring();
  await put(gym._id, [
    { effectiveDate: "2026-10-05", amount: 12 },
    { effectiveDate: "2027-01-05", amount: 19 },
    { effectiveDate: "2027-01-05", amount: 20 },
  ]);
  assert.deepEqual(await stored(gym._id), { amount: 1200, schedule: [["2026-10-05", 1200], ["2027-01-05", 2000]] });
});

test("schedule: one amount throughout, or an empty list, leaves a plain amount", async () => {
  const gym = await recurring();
  await put(gym._id, [{ effectiveDate: "2026-11-05", amount: 18 }]);
  // Emptied: the amount in effect today stays
  assert.equal((await put(gym._id, [])).status, 200);
  assert.deepEqual(await stored(gym._id), { amount: 1800, schedule: [] });
  await put(gym._id, [{ effectiveDate: "2026-10-05", amount: 21 }]);
  assert.deepEqual(await stored(gym._id), { amount: 2100, schedule: [] });
});

test("schedule: refused for a one-off transaction, a missing one, and bad input", async () => {
  const once = (await t.call("POST", "/api/transactions", { amount: 15, date: "2026-11-10", description: "Shoes", accountId: bank._id, type: "debit" })).body as TransactionDoc;
  assert.equal((await put(once._id, [{ effectiveDate: "2027-01-05", amount: 20 }])).status, 400);
  assert.equal((await put("0123456789abcdef01234567", [])).status, 404);
  assert.equal((await put("nope", [])).status, 404);
  const gym = await recurring();
  for (const entries of [[{ effectiveDate: "2027-01", amount: 20 }], [{ effectiveDate: "2027-01-05", amount: 0 }], [{ effectiveDate: "2027-01-05" }], "x"]) {
    assert.equal((await put(gym._id, entries)).status, 400, JSON.stringify(entries));
  }
  assert.deepEqual(await stored(gym._id), { amount: 1500, schedule: [] });
});

test("schedule: the Datasheet's Salary and Rent and a payment plan's transfer are refused", async () => {
  const rent = await recurring({ description: "Rent", amount: 1450 });
  await profiles(t.store).insert({ rentTransactionId: rent._id } as never);
  assert.deepEqual(await put(rent._id, [{ effectiveDate: "2027-01-05", amount: 1500 }]), {
    status: 409,
    body: { error: "The Datasheet manages this transaction's amounts" },
  });

  const loan = (await t.call("POST", "/api/accounts", { name: "Loan", type: "debt", balance: 300 })).body as AccountDoc;
  const payment = await recurring({ description: "Loan payment", type: "transfer", toAccountId: loan._id, amount: 50 });
  await accounts(t.store).updateById(loan._id, { $set: { paymentTransactionId: payment._id } });
  assert.deepEqual(await put(payment._id, [{ effectiveDate: "2027-01-05", amount: 60 }]), {
    status: 409,
    body: { error: "A payment plan manages this transaction's amounts" },
  });
  assert.deepEqual(await stored(rent._id), { amount: 145000, schedule: [] });
});
