import { test } from "node:test";
import assert from "node:assert/strict";
import type { AccountType } from "@/types/finance/account";
import { netWorthPoints, rangeDates, snapshotsToDrop, totalsOf } from "./net-worth";

test("snapshotsToDrop: beyond 90 days only the last recorded day of each month is kept", () => {
  const today = "2026-11-29";
  const dates = [
    "2026-05-03", "2026-05-20", "2026-05-28", // May: keep the 28th
    "2026-06-30",                             // alone in June: kept
    "2026-08-01", "2026-08-30",               // 30 Aug is 91 days back: August keeps it, drops the 1st
    "2026-08-31",                             // exactly 90 days back: inside the window
    "2026-09-01", "2026-11-28", "2026-11-29",
  ];
  assert.deepEqual(snapshotsToDrop(dates, today), ["2026-05-03", "2026-05-20", "2026-08-01"]);
  assert.deepEqual(snapshotsToDrop([], today), []);
  assert.deepEqual(snapshotsToDrop(["2026-11-01", "2026-11-02"], today), []);
  // Order in does not matter
  assert.deepEqual(snapshotsToDrop(["2026-05-28", "2026-05-03"], today), ["2026-05-03"]);
});

test("rangeDates: 30 days daily; a year and all-time by month end, always ending today", () => {
  const d30 = rangeDates("30d", "2026-03-02", "2020-01-01");
  assert.deepEqual([d30.length, d30[0], d30[1], d30[29]], [30, "2026-02-01", "2026-02-02", "2026-03-02"]);
  assert.deepEqual(rangeDates("1y", "2026-03-02", "2020-01-01"), [
    "2025-04-30", "2025-05-31", "2025-06-30", "2025-07-31", "2025-08-31", "2025-09-30",
    "2025-10-31", "2025-11-30", "2025-12-31", "2026-01-31", "2026-02-28", "2026-03-02",
  ]);
  assert.deepEqual(rangeDates("all", "2024-03-02", "2023-12-15"), ["2023-12-31", "2024-01-31", "2024-02-29", "2024-03-02"]);
  // Nothing earlier than this month: just today
  assert.deepEqual(rangeDates("all", "2026-03-02", "2026-03-01"), ["2026-03-02"]);
  assert.deepEqual(rangeDates("all", "2026-03-02", "2026-07-01"), ["2026-03-02"]);
});

const TYPES = new Map<string, AccountType>([["bank", "bank"], ["save", "bank"], ["card", "credit_card"], ["loan", "debt"]]);

test("totalsOf: banks are assets, cards and loans are debts, unknown accounts are left out", () => {
  assert.deepEqual(totalsOf({ bank: 1000, save: 500, card: 300, loan: 2000, gone: 9999 }, TYPES), { assets: 1500, liabilities: 2300, netWorth: -800 });
  assert.deepEqual(totalsOf({}, TYPES), { assets: 0, liabilities: 0, netWorth: 0 });
});

test("netWorthPoints: recorded from the latest snapshot on or before the date, estimated before the first", () => {
  const snapshots = [
    { date: "2026-11-10", balances: { bank: 1000, card: 200 } },
    { date: "2026-11-20", balances: { bank: 1500, card: 100 } },
  ];
  const rebuilt = new Map([
    ["2026-11-05", { bank: 800, card: 250 }],
    ["2026-11-12", { bank: 1, card: 1 }], // on or after the first recording: never used
  ]);
  const points = netWorthPoints(["2026-11-01", "2026-11-05", "2026-11-10", "2026-11-12", "2026-11-19", "2026-11-20", "2026-11-29"], snapshots, rebuilt, TYPES);
  assert.deepEqual(points.map((p) => [p.date, p.netWorth, p.estimated]), [
    // 1 Nov has neither a recording nor a rebuilt value: skipped
    ["2026-11-05", 550, true],
    ["2026-11-10", 800, false],
    ["2026-11-12", 800, false], // a day with no visit takes the earlier recording
    ["2026-11-19", 800, false],
    ["2026-11-20", 1400, false],
    ["2026-11-29", 1400, false],
  ]);
  assert.deepEqual(points[0], { date: "2026-11-05", assets: 800, liabilities: 250, netWorth: 550, balances: { bank: 800, card: 250 }, estimated: true });
  // Unsorted snapshots give the same answer
  assert.deepEqual(netWorthPoints(["2026-11-19"], [...snapshots].reverse(), rebuilt, TYPES)[0].netWorth, 800);
  // No recordings at all: only what was rebuilt
  assert.deepEqual(netWorthPoints(["2026-11-05", "2026-11-12"], [], rebuilt, TYPES).map((p) => [p.date, p.estimated]), [["2026-11-05", true], ["2026-11-12", true]]);
});
