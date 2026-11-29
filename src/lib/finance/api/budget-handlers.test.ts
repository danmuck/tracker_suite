import { test } from "node:test";
import assert from "node:assert/strict";
import type { Budget } from "@/types/finance/budget";
import { budgets } from "./docs";
import { setup } from "./test-helpers";

let t = setup();
test.beforeEach(() => { t = setup(); });

const list = async () =>
  ((await t.call("GET", "/api/budgets")).body as { data: Budget[] }).data.map((b) => [b.category, b.targets]);
const put = (category: string, from: string, cents: unknown) =>
  t.call("PUT", `/api/budgets/${encodeURIComponent(category)}`, { from, cents });

test("budgets: a target is created, listed by category, and carries dated changes", async () => {
  assert.deepEqual(await list(), []);
  const made = await put("spending", "2026-11", 30000);
  assert.equal(made.status, 200);
  const doc = (made.body as { data: Budget }).data;
  assert.deepEqual([doc.category, doc.targets], ["spending", [{ from: "2026-11", cents: 30000 }]]);
  await put("bills", "2026-10", 90000);
  assert.deepEqual(await list(), [
    ["bills", [{ from: "2026-10", cents: 90000 }]],
    ["spending", [{ from: "2026-11", cents: 30000 }]],
  ]);
});

test("budgets: a change applies from its month on, drops later changes and leaves earlier ones", async () => {
  await put("spending", "2026-09", 10000);
  await put("spending", "2026-11", 30000);
  await put("spending", "2026-12", 35000);
  await put("spending", "2026-11", 20000);
  assert.deepEqual(await list(), [["spending", [{ from: "2026-09", cents: 10000 }, { from: "2026-11", cents: 20000 }]]]);
  assert.equal(await budgets(t.store).count(), 1);
});

test("budgets: removing from a later month keeps the history; removing every amount deletes the budget", async () => {
  await put("spending", "2026-11", 30000);
  const stopped = await put("spending", "2026-12", null);
  assert.deepEqual((stopped.body as { data: Budget }).data.targets, [{ from: "2026-11", cents: 30000 }, { from: "2026-12", cents: null }]);
  assert.deepEqual(await put("spending", "2026-11", null), { status: 200, body: { deleted: true } });
  assert.equal(await budgets(t.store).count(), 0);
  // Nothing to remove is not an error
  assert.deepEqual(await put("bills", "2026-11", null), { status: 200, body: { deleted: true } });
  assert.equal(await budgets(t.store).count(), 0);
});

test("budgets: bad input is a 400 and stores nothing", async () => {
  await put("spending", "2026-11", 30000);
  const before = await list();
  for (const [from, cents] of [["2026-13", 100], ["2026-1", 100], ["2026-11-01", 100], ["2026-11", 0], ["2026-11", -5], ["2026-11", 12.5], ["2026-11", "100"], ["2026-11", 100_000_001]] as const) {
    const res = await put("spending", from, cents);
    assert.deepEqual([res.status, (res.body as { error: string }).error], [400, "Validation failed"], `${from} ${cents}`);
  }
  assert.deepEqual(await t.call("PUT", "/api/budgets/spending", { from: "2026-11" }).then((r) => r.status), 400);
  assert.deepEqual(await put("nope", "2026-11", 100), { status: 400, body: { error: "Unknown category" } });
  assert.deepEqual(await put("   ", "2026-11", 100), { status: 400, body: { error: "Unknown category" } });
  assert.deepEqual(await list(), before);
});

test("budgets: the category in the path is trimmed and lowercased, and may hold spaces or a slash", async () => {
  await put(" Spending ", "2026-11", 30000);
  await t.call("POST", "/api/categories", { name: "Eating Out", color: "#112233", icon: "Dog" });
  await t.call("POST", "/api/categories", { name: "home/garden", color: "#112233", icon: "Dog" });
  assert.equal((await put("eating out", "2026-11", 5000)).status, 200);
  assert.equal((await put("Home/Garden", "2026-11", 7000)).status, 200);
  assert.deepEqual((await list()).map(([c]) => c), ["eating out", "home/garden", "spending"]);
});

test("budgets: a target can be set before categories were ever listed", async () => {
  // The default categories are seeded on demand
  assert.equal((await put("bills", "2026-11", 90000)).status, 200);
});
