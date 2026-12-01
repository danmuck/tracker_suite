import { test } from "node:test";
import assert from "node:assert/strict";
import { OVERALL_SCOPE } from "@/lib/finance/weekly-budget";
import type { WeeklyLimit, WeeklyLimitStep } from "@/types/finance/weekly-limit";
import { weeklyLimits } from "./docs";
import { setup } from "./test-helpers";

let t = setup();
test.beforeEach(() => { t = setup(); });

const amount = (from: string, cents: number | null): WeeklyLimitStep => ({ from, cents, percent: null });
const share = (from: string, percent: number): WeeklyLimitStep => ({ from, cents: null, percent });
const list = async () =>
  ((await t.call("GET", "/api/weekly-limits")).body as { data: WeeklyLimit[] }).data.map((l) => [l.scope, l.steps]);
const put = (scope: string, steps: unknown) => t.call("PUT", `/api/weekly-limits/${encodeURIComponent(scope)}`, { steps });

test("weekly limits: the overall limit and a category limit are stored with their dated changes", async () => {
  assert.deepEqual(await list(), []);
  // 17 Nov 2026 is a Tuesday: the change is moved to that week's Sunday
  const made = await put(OVERALL_SCOPE, [amount("2026-11-17", 15000)]);
  assert.equal(made.status, 200);
  assert.deepEqual((made.body as { data: WeeklyLimit }).data.steps, [amount("2026-11-15", 15000)]);
  await put("spending", [share("2027-01-03", 0.1), amount("2026-11-15", 6000)]);
  assert.deepEqual(await list(), [
    [OVERALL_SCOPE, [amount("2026-11-15", 15000)]],
    ["spending", [amount("2026-11-15", 6000), share("2027-01-03", 0.1)]],
  ]);
});

test("weekly limits: a save replaces the whole list; two changes in one week keep the later", async () => {
  await put(OVERALL_SCOPE, [amount("2026-11-15", 15000), amount("2026-12-06", 20000)]);
  await put(OVERALL_SCOPE, [amount("2026-11-01", 10000), amount("2026-11-03", 12000), amount("2026-11-29", null)]);
  assert.deepEqual(await list(), [[OVERALL_SCOPE, [amount("2026-11-01", 12000), amount("2026-11-29", null)]]]);
  assert.equal(await weeklyLimits(t.store).count(), 1);
});

test("weekly limits: a list with no amount or percent deletes the limit", async () => {
  await put(OVERALL_SCOPE, [amount("2026-11-15", 15000)]);
  assert.deepEqual(await put(OVERALL_SCOPE, [amount("2026-11-15", null)]), { status: 200, body: { deleted: true } });
  assert.equal(await weeklyLimits(t.store).count(), 0);
  assert.deepEqual(await put(OVERALL_SCOPE, []), { status: 200, body: { deleted: true } });
  assert.deepEqual(await put("bills", []), { status: 200, body: { deleted: true } });
  assert.equal(await weeklyLimits(t.store).count(), 0);
});

test("weekly limits: bad changes are refused and nothing is written", async () => {
  for (const steps of [
    [amount("2026-11", 100)],
    [amount("2026-02-30", 100)],
    [amount("2026-11-15", 0)],
    [amount("2026-11-15", 12.5)],
    [amount("2026-11-15", 100_000_001)],
    [share("2026-11-15", 0)],
    [share("2026-11-15", 1.5)],
    [{ from: "2026-11-15", cents: 100, percent: 0.1 }],
    [{ from: "2026-11-15" }],
    "nope",
  ]) {
    assert.equal((await put(OVERALL_SCOPE, steps)).status, 400, JSON.stringify(steps));
  }
  assert.equal((await t.call("PUT", `/api/weekly-limits/${OVERALL_SCOPE}`, {})).status, 400);
  assert.equal(await weeklyLimits(t.store).count(), 0);
});

test("weekly limits: a category scope must be a spending category", async () => {
  assert.deepEqual(await put("no such thing", [amount("2026-11-15", 100)]), { status: 400, body: { error: "Unknown category" } });
  assert.deepEqual(await put("transfer", [amount("2026-11-15", 100)]), { status: 400, body: { error: "Unknown category" } });
  assert.equal((await put(" Spending ", [amount("2026-11-15", 100)])).status, 200);
  await t.call("POST", "/api/categories", { name: "Eating Out", color: "#112233", icon: "Dog" });
  assert.equal((await put("eating out", [amount("2026-11-15", 100)])).status, 200);
  assert.deepEqual((await list()).map(([scope]) => scope), ["eating out", "spending"]);
});
