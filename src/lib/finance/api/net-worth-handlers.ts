// Net worth route as a store-backed handler, shared by the server and browser data modes.
// Served by src/app/api/net-worth/route.ts, which only calls serve().
// Pure: no framework, browser or server imports (browser-reachable).

import { fail, ok, type Handler } from "@/lib/data/api";
import { fromDateStr, localDateStr, toDateStr } from "@/lib/finance/dates";
import { netWorthPoints, rangeDates } from "@/lib/finance/net-worth";
import { buildProjection } from "@/lib/finance/projection-engine";
import type { AccountType } from "@/types/finance/account";
import type { NetWorthData, NetWorthRange } from "@/types/finance/net-worth";
import { catchUp } from "./catch-up";
import { accounts, shapeAccount, shapeTransaction, snapshots, transactions } from "./docs";
import { recordSnapshot } from "./snapshots";

const RANGES: readonly string[] = ["30d", "1y", "all"] satisfies NetWorthRange[];
/** "all" reaches at most this far back */
const MAX_YEARS = 5;
const DAY_MS = 86_400_000;
const dayBefore = (date: string) => new Date(fromDateStr(date).getTime() - DAY_MS).toISOString().slice(0, 10);

/**
 * GET /api/net-worth?range=30d|1y|all — assets, debts and net worth over time. Days from the
 * first recording on come from recorded balances. Earlier days are rebuilt by running the
 * projection engine backwards from the first recording through the stored transactions, and are
 * flagged estimated: balances corrected by hand leave no trace to rebuild from.
 */
export const getNetWorth: Handler = async ({ store, query, now }) => {
  const range = (query.get("range") || "1y") as NetWorthRange;
  // Checked before anything is written
  if (!RANGES.includes(range)) return fail(400, "Invalid range");

  await catchUp(store, now);
  await recordSnapshot(store, now);

  const today = localDateStr(now);
  const accts = (await accounts(store).find()).map(shapeAccount);
  const types = new Map<string, AccountType>(accts.map((a) => [a._id, a.type]));
  const recorded = await snapshots(store).find({}, { sort: { date: 1, _id: 1 } });
  const first = recorded[0];
  const firstRecorded = first?.date ?? null;

  const txs = (await transactions(store).find()).map(shapeTransaction);
  // Where a transaction's effect begins: its date, or its rule's first occurrence
  const starts = txs.map((t) => toDateStr(t.isRecurring && t.recurrenceRule ? t.recurrenceRule.startDate : t.date));
  const earliestTx = starts.length > 0 ? starts.reduce((a, b) => (a < b ? a : b)) : null;
  const cap = `${Number(today.slice(0, 4)) - MAX_YEARS}${today.slice(4)}`;
  const known = [earliestTx, firstRecorded, today].filter((d): d is string => d != null).reduce((a, b) => (a < b ? a : b));
  const dates = rangeDates(range, today, known < cap ? cap : known);

  const rebuilt = new Map<string, Record<string, number>>();
  const wanted = first ? dates.filter((d) => d < first.date) : [];
  if (first && earliestTx && earliestTx < first.date && wanted.length > 0) {
    // The day before the first transaction shows the balance things started from
    const from = [wanted[0], dayBefore(earliestTx)].reduce((a, b) => (a > b ? a : b));
    // The engine rewinds from the balances it is given, as of `today`: hand it the first
    // recording's, on that day, and the walk forward ends exactly on the recording
    const result = buildProjection({
      accounts: accts.filter((a) => first.balances[a._id] !== undefined).map((a) => ({ ...a, balance: first.balances[a._id], isArchived: false })),
      transactions: txs.filter((t) => t.isRecurring || toDateStr(t.date) <= first.date),
      startDate: fromDateStr(from),
      endDate: fromDateStr(first.date),
      granularity: "daily",
      today: first.date,
    });
    for (const day of result.timeline) {
      const date = day.date.slice(0, 10);
      if (date < first.date) rebuilt.set(date, day.balances);
    }
  }

  const points = netWorthPoints(dates, recorded, rebuilt, types);
  const seen = new Set(points.flatMap((p) => Object.keys(p.balances)));
  const data: NetWorthData = {
    points,
    firstRecorded,
    accounts: accts
      .filter((a) => !a.isArchived || seen.has(a._id))
      .map((a) => ({ _id: a._id, name: a.name, type: a.type, isArchived: !!a.isArchived }))
      .sort((a, b) => a.name.localeCompare(b.name) || a._id.localeCompare(b._id)),
  };
  return ok({ data });
};
