import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatch } from "@/lib/data/dispatch";
import type { Store } from "@/lib/data/store";
import type { NetWorthData } from "@/types/finance/net-worth";
import { snapshots, type AccountDoc } from "./docs";
import { financeRoutes } from "./routes";
import { NOW, setup } from "./test-helpers";

// The clock starts at 17 Nov 2026 (test-helpers NOW)
let t = setup();
test.beforeEach(() => { t = setup(); });

const acct = async (body: object) => (await t.call("POST", "/api/accounts", body)).body as AccountDoc;
const visit = () => t.call("GET", "/api/accounts");
const onDay = (day: string) => t.setNow(new Date(`${day}T15:00:00.000Z`));
const netWorth = async (range = "30d") => ((await t.call("GET", `/api/net-worth?range=${range}`)).body as { data: NetWorthData }).data;
const recorded = async () => (await snapshots(t.store).find({}, { sort: { date: 1 } })).map((s) => [s.date, s.balances]);
const row = (data: NetWorthData, date: string) => {
  const p = data.points.find((x) => x.date === date);
  return p ? [p.netWorth, p.estimated] : null;
};

test("listing accounts records the day once, and again only when a balance changed", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  const cash = (await visit()).body as AccountDoc[];
  const cashId = cash.find((a) => a.isCash)!._id;
  assert.deepEqual(await recorded(), [["2026-11-17", { [bank._id]: 100000, [cashId]: 0 }]]);
  assert.equal(t.writes("financeSnapshots"), 1);

  await visit();
  await t.call("GET", "/api/accounts?type=bank");
  assert.equal(t.writes("financeSnapshots"), 1, "nothing changed, nothing written");

  await t.call("PUT", `/api/accounts/${bank._id}`, { name: "Bank", type: "bank", balance: 1250 });
  await visit();
  assert.deepEqual(await recorded(), [["2026-11-17", { [bank._id]: 125000, [cashId]: 0 }]]);
  assert.equal(t.writes("financeSnapshots"), 2);

  onDay("2026-11-18");
  await visit();
  assert.deepEqual((await recorded()).map(([date]) => date), ["2026-11-17", "2026-11-18"]);
});

test("a failure to record does not fail the accounts list", async () => {
  await acct({ name: "Bank", type: "bank", balance: 1000 });
  const broken: Store = {
    collection: (name) => {
      if (name === "financeSnapshots") throw new Error("storage is full");
      return t.store.collection(name);
    },
  };
  const res = await dispatch(financeRoutes, broken, "GET", "/api/accounts", undefined, NOW);
  assert.equal(res.status, 200);
  assert.equal((res.body as AccountDoc[]).length, 2);
});

test("net worth: the first ever request records today and answers with it", async () => {
  await acct({ name: "Bank", type: "bank", balance: 1000 });
  await acct({ name: "Card", type: "credit_card", balance: 300, creditLimit: 1000 });
  const data = await netWorth();
  assert.equal(data.firstRecorded, "2026-11-17");
  assert.equal(data.points.length, 1, "no transactions, so nothing earlier to rebuild");
  const { balances, ...totals } = data.points[0];
  assert.deepEqual(totals, { date: "2026-11-17", assets: 100000, liabilities: 30000, netWorth: 70000, estimated: false });
  assert.equal(Object.keys(balances).length, 3);
  assert.deepEqual(data.accounts.map((a) => [a.name, a.type, a.isArchived]), [["Bank", "bank", false], ["Card", "credit_card", false], ["Cash", "bank", false]]);
});

test("net worth: days before the first recording are rebuilt from transactions, and meet it without a jump", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  const card = await acct({ name: "Card", type: "credit_card", balance: 300, creditLimit: 1000 });
  const post = (body: object) => t.call("POST", "/api/transactions", { description: "t", categoryTags: [], accountId: bank._id, ...body });
  await post({ type: "debit", amount: 100, date: "2026-11-10" });                       // bank 900
  await post({ type: "credit", amount: 400, date: "2026-11-12" });                      // bank 1300
  await post({ type: "transfer", amount: 200, date: "2026-11-14", toAccountId: card._id }); // bank 1100, card owes 100
  await post({ type: "debit", amount: 75, date: "2026-11-25" });                        // still to come: not in any past day

  const data = await netWorth();
  assert.equal(data.firstRecorded, "2026-11-17");
  assert.deepEqual(row(data, "2026-11-17"), [100000, false]); // 1100 − 100
  // Walking back: before the transfer 1300 − 300, before the credit 900 − 300, before the debit 1000 − 300
  assert.deepEqual(row(data, "2026-11-16"), [100000, true]);
  assert.deepEqual(row(data, "2026-11-14"), [100000, true]);
  assert.deepEqual(row(data, "2026-11-13"), [100000, true]);
  assert.deepEqual(row(data, "2026-11-12"), [100000, true]);
  assert.deepEqual(row(data, "2026-11-11"), [60000, true]);
  assert.deepEqual(row(data, "2026-11-10"), [60000, true]);
  assert.deepEqual(row(data, "2026-11-09"), [70000, true], "the day before the first transaction");
  assert.equal(row(data, "2026-11-08"), null, "nothing is known before that");
  const day13 = data.points.find((p) => p.date === "2026-11-13")!;
  assert.deepEqual([day13.assets, day13.liabilities], [130000, 30000]);
  assert.deepEqual(data.points.map((p) => p.date), [...data.points.map((p) => p.date)].sort());
});

test("net worth: an account opened later joins from its first recording; an archived one stays in the past", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  await t.call("POST", "/api/transactions", { description: "t", categoryTags: [], accountId: bank._id, type: "debit", amount: 100, date: "2026-11-10" });
  await visit(); // 17 Nov: bank 900

  onDay("2026-11-20");
  const savings = await acct({ name: "Savings", type: "bank", balance: 500 });
  await visit();

  onDay("2026-11-22");
  await t.call("PATCH", `/api/accounts/${savings._id}`, { isArchived: true });
  const data = await netWorth();
  assert.deepEqual(row(data, "2026-11-09"), [100000, true]);
  assert.deepEqual(row(data, "2026-11-16"), [90000, true]);
  assert.deepEqual(row(data, "2026-11-17"), [90000, false]);
  assert.deepEqual(row(data, "2026-11-19"), [90000, false], "no visit: the earlier recording");
  assert.deepEqual(row(data, "2026-11-20"), [140000, false]);
  assert.deepEqual(row(data, "2026-11-21"), [140000, false]);
  assert.deepEqual(row(data, "2026-11-22"), [90000, false], "archived accounts are not recorded");
  assert.deepEqual(data.accounts.map((a) => [a.name, a.isArchived]), [["Bank", false], ["Cash", false], ["Savings", true]]);
  assert.ok(data.points.filter((p) => p.estimated).every((p) => p.balances[savings._id] === undefined));
});

test("net worth: a year and all-time are monthly; a bad range is a 400 that records nothing", async () => {
  const bank = await acct({ name: "Bank", type: "bank", balance: 1000 });
  await t.call("POST", "/api/transactions", { description: "old", categoryTags: [], accountId: bank._id, type: "credit", amount: 250, date: "2026-08-15" });
  assert.deepEqual(await t.call("GET", "/api/net-worth?range=5y"), { status: 400, body: { error: "Invalid range" } });
  assert.equal(await snapshots(t.store).count(), 0);

  const all = await netWorth("all");
  assert.deepEqual(all.points.map((p) => [p.date, p.netWorth, p.estimated]), [
    ["2026-08-31", 125000, true],
    ["2026-09-30", 125000, true],
    ["2026-10-31", 125000, true],
    ["2026-11-17", 125000, false],
  ]);
  const year = await netWorth("1y");
  assert.deepEqual(year.points.map((p) => p.date), ["2026-08-31", "2026-09-30", "2026-10-31", "2026-11-17"]);
});
