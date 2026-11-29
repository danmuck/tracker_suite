import { test } from "node:test";
import assert from "node:assert/strict";
import type { GoalWithStatus, Goal } from "@/types/finance/goal";
import type { ProjectionResult } from "@/types/finance/projection";
import { goals, type AccountDoc } from "./docs";
import { setup } from "./test-helpers";

// The clock is 17 Nov 2026 (test-helpers NOW)
let t = setup();
test.beforeEach(() => { t = setup(); });

const acct = async (body: object) => (await t.call("POST", "/api/accounts", body)).body as AccountDoc;
const monthly = (body: object) =>
  t.call("POST", "/api/transactions", {
    description: "Monthly", categoryTags: [], date: "2026-12-01", isRecurring: true,
    recurrenceRule: { frequency: "monthly", dayOfMonth: 1, startDate: "2026-12-01" }, ...body,
  });
const list = async () => ((await t.call("GET", "/api/goals")).body as { data: GoalWithStatus[] }).data;
const create = (body: object) => t.call("POST", "/api/goals", body);
const made = async (body: object) => ((await create(body)).body as { data: Goal }).data;
const projection = async (end: string) =>
  ((await t.call("GET", `/api/projections?startDate=2026-11-17&endDate=${end}`)).body as { data: ProjectionResult }).data;

test("goals: kind, starting balance and start day come from the account and the clock", async () => {
  const bank = await acct({ name: "Savings", type: "bank", balance: 2000 });
  const loan = await acct({ name: "Loan", type: "debt", balance: 3000 });
  const save = await create({ name: "  Emergency fund ", accountId: bank._id, targetDollars: 5000, targetDate: "2027-06-01" });
  assert.equal(save.status, 201);
  const { _id, createdAt, updatedAt, ...rest } = (save.body as { data: Goal }).data;
  assert.ok(_id && createdAt && updatedAt);
  assert.deepEqual(rest, { name: "Emergency fund", accountId: bank._id, kind: "save", targetCents: 500000, startCents: 200000, startDate: "2026-11-17", targetDate: "2027-06-01" });
  // A payoff goal ignores any target amount
  const payoff = await made({ name: "Clear the loan", accountId: loan._id, targetDollars: 99 });
  assert.deepEqual([payoff.kind, payoff.targetCents, payoff.startCents, payoff.targetDate], ["payoff", 0, 300000, null]);
  assert.deepEqual((await list()).map((g) => [g.name, g.accountName]), [["Clear the loan", "Loan"], ["Emergency fund", "Savings"]]);
});

test("goals: bad input is a 400 and stores nothing", async () => {
  const bank = await acct({ name: "Savings", type: "bank", balance: 2000 });
  const card = await acct({ name: "Card", type: "credit_card", balance: 0, creditLimit: 1000 });
  const old = await acct({ name: "Old", type: "bank", balance: 10 });
  await t.call("PATCH", `/api/accounts/${old._id}`, { isArchived: true });
  const ok = { name: "Fund", accountId: bank._id, targetDollars: 5000 };
  const error = async (body: object) => { const r = await create(body); return [r.status, (r.body as { error: string }).error]; };

  assert.deepEqual(await error({ ...ok, name: "   " }), [400, "Validation failed"]);
  assert.deepEqual(await error({ ...ok, name: "x".repeat(61) }), [400, "Validation failed"]);
  assert.deepEqual(await error({ ...ok, targetDollars: 0 }), [400, "Validation failed"]);
  assert.deepEqual(await error({ ...ok, targetDate: "next year" }), [400, "Validation failed"]);
  assert.deepEqual(await error({ ...ok, targetDollars: undefined }), [400, "A target amount is required"]);
  assert.deepEqual(await error({ ...ok, accountId: "a".repeat(24) }), [400, "Account not found"]);
  assert.deepEqual(await error({ ...ok, accountId: "nope" }), [400, "Account not found"]);
  assert.deepEqual(await error({ ...ok, accountId: old._id }), [400, "Account is archived"]);
  assert.deepEqual(await error({ ...ok, targetDollars: 2000 }), [400, "Already reached"]);
  assert.deepEqual(await error({ name: "Card", accountId: card._id }), [400, "Already reached"]);
  for (const targetDate of ["2026-11-17", "2026-01-01", "2027-02-30"]) {
    assert.deepEqual(await error({ ...ok, targetDate }), [400, "Target date must be after today"], targetDate);
  }
  assert.equal(await goals(t.store).count(), 0);

  assert.equal((await create(ok)).status, 201);
  assert.deepEqual(await error({ ...ok, name: "Second" }), [400, "This account already has a goal"]);
  assert.equal(await goals(t.store).count(), 1);
});

test("goals: a savings goal is reached on the day the Projections balance first meets it", async () => {
  const bank = await acct({ name: "Savings", type: "bank", balance: 2000 });
  await monthly({ type: "credit", accountId: bank._id, amount: 1000 });
  await made({ name: "Fund", accountId: bank._id, targetDollars: 5000, targetDate: "2027-03-01" });
  const [goal] = await list();
  assert.deepEqual(goal.status, { currentCents: 200000, progress: 0, reached: false, reachedOn: "2027-02-01", onTrack: true, lateDays: null });
  const shown = (await projection("2027-12-31")).timeline.find((d) => d.balances[bank._id] >= 500000)!;
  assert.equal(shown.date.slice(0, 10), goal.status.reachedOn);

  // A deadline it will miss
  await t.call("PUT", `/api/goals/${goal._id}`, { targetDate: "2027-01-15" });
  const late = (await list())[0].status;
  assert.deepEqual([late.onTrack, late.lateDays], [false, 17]);
});

test("goals: a payoff goal is reached on the Projections payoff date", async () => {
  const bank = await acct({ name: "Checking", type: "bank", balance: 20000 });
  const loan = await acct({ name: "Loan", type: "debt", balance: 3000 });
  await monthly({ type: "transfer", accountId: bank._id, toAccountId: loan._id, amount: 1000 });
  await made({ name: "Clear the loan", accountId: loan._id });
  const [goal] = await list();
  const { payoffDates } = (await projection("2027-12-31")).summary;
  assert.equal(goal.status.reachedOn, "2027-02-01");
  assert.equal(payoffDates[loan._id]?.slice(0, 10), goal.status.reachedOn);
  assert.deepEqual([goal.status.currentCents, goal.status.progress, goal.status.reached], [300000, 0, false]);
});

test("goals: beyond two years the whole horizon is searched; with nothing coming in there is no date", async () => {
  const slow = await acct({ name: "Slow", type: "bank", balance: 0 });
  const idle = await acct({ name: "Idle", type: "bank", balance: 100 });
  await monthly({ type: "credit", accountId: slow._id, amount: 100 });
  await made({ name: "A slow one", accountId: slow._id, targetDollars: 5000 }); // 50 months
  await made({ name: "B never", accountId: idle._id, targetDollars: 5000, targetDate: "2027-01-01" });
  const [a, b] = await list();
  assert.equal(a.status.reachedOn, "2031-01-01");
  assert.deepEqual([b.status.reachedOn, b.status.onTrack, b.status.lateDays], [null, false, null]);
});

test("goals: reached, dipped again, and on an archived account", async () => {
  const bank = await acct({ name: "Savings", type: "bank", balance: 2000 });
  const old = await acct({ name: "Old", type: "bank", balance: 10 });
  await monthly({ type: "credit", accountId: bank._id, amount: 1000 });
  await monthly({ type: "credit", accountId: old._id, amount: 1000 });
  const fund = await made({ name: "Fund", accountId: bank._id, targetDollars: 5000, targetDate: "2027-06-01" });
  await made({ name: "Old fund", accountId: old._id, targetDollars: 500 });
  await t.call("PATCH", `/api/accounts/${old._id}`, { isArchived: true });

  const setBalance = (balance: number) => t.call("PUT", `/api/accounts/${bank._id}`, { name: "Savings", type: "bank", balance });
  await setBalance(6000);
  let [reached, archived] = await list();
  assert.deepEqual(reached.status, { currentCents: 600000, progress: 1, reached: true, reachedOn: null, onTrack: null, lateDays: null });
  assert.deepEqual([archived.accountName, archived.status.reached, archived.status.reachedOn], ["Old", false, null]);

  await setBalance(4500);
  [reached, archived] = await list();
  assert.deepEqual([reached.status.reached, reached.status.reachedOn, reached.status.onTrack], [false, "2026-12-01", true]);
  assert.equal(reached._id, fund._id);
});

test("goals: update changes name, target and date; delete removes; unknown ids are 404", async () => {
  const bank = await acct({ name: "Savings", type: "bank", balance: 2000 });
  const goal = await made({ name: "Fund", accountId: bank._id, targetDollars: 5000, targetDate: "2027-06-01" });
  const put = (body: object) => t.call("PUT", `/api/goals/${goal._id}`, body);
  const updated = (await put({ name: " Rainy day ", targetDollars: 7500.5, targetDate: null })).body as { data: Goal };
  assert.deepEqual([updated.data.name, updated.data.targetCents, updated.data.targetDate, updated.data.startCents, updated.data.accountId], ["Rainy day", 750050, null, 200000, bank._id]);
  assert.deepEqual([(await put({ targetDate: "2026-11-17" })).status, (await put({ targetDollars: 1500 })).status, (await put({ name: "" })).status], [400, 400, 400]);
  assert.equal((await goals(t.store).findById(goal._id))!.targetCents, 750050);

  assert.equal((await t.call("PUT", `/api/goals/${"a".repeat(24)}`, { name: "x" })).status, 404);
  assert.equal((await t.call("DELETE", "/api/goals/nope")).status, 404);
  assert.deepEqual(await t.call("DELETE", `/api/goals/${goal._id}`), { status: 200, body: { success: true } });
  assert.equal((await t.call("DELETE", `/api/goals/${goal._id}`)).status, 404);
  assert.deepEqual(await list(), []);
});

test("goals: deleting the account removes its goal; its type cannot cross between bank and liability", async () => {
  const bank = await acct({ name: "Savings", type: "bank", balance: 2000 });
  const loan = await acct({ name: "Loan", type: "debt", balance: 3000 });
  await made({ name: "Fund", accountId: bank._id, targetDollars: 5000 });
  await made({ name: "Clear", accountId: loan._id });

  const retype = await t.call("PUT", `/api/accounts/${bank._id}`, { name: "Savings", type: "credit_card", balance: 2000 });
  assert.deepEqual(retype, { status: 400, body: { error: "Remove this account's goal first" } });
  // Card and loan are both liabilities: the payoff goal still fits
  assert.equal((await t.call("PUT", `/api/accounts/${loan._id}`, { name: "Loan", type: "credit_card", balance: 3000 })).status, 200);

  assert.equal((await t.call("DELETE", `/api/accounts/${bank._id}`)).status, 200);
  assert.deepEqual((await list()).map((g) => g.name), ["Clear"]);
});
