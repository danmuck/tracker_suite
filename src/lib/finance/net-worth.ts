// Net worth history: which days to plot, how recorded and rebuilt balances combine into points,
// and which old recordings to thin. Pure: no framework, browser or server imports.

import type { AccountType } from "@/types/finance/account";
import type { BalanceSnapshot, NetWorthPoint, NetWorthRange } from "@/types/finance/net-worth";

const DAY_MS = 86_400_000;
/** Recordings newer than this are kept daily; older ones thin to one per month */
export const DAILY_DAYS = 90;

const toUtc = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
const fromUtc = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const shiftDays = (date: string, days: number) => fromUtc(toUtc(date) + days * DAY_MS);
/** The last day of the month `offset` months from `month` (yyyy-MM) */
const monthEnd = (month: string, offset = 0) =>
  fromUtc(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) + offset, 0));

/** Recorded days to delete: more than 90 days before `today`, and not the last recorded day of their month */
export function snapshotsToDrop(dates: string[], today: string): string[] {
  const cutoff = shiftDays(today, -DAILY_DAYS);
  const old = dates.filter((d) => d < cutoff).sort();
  const lastOfMonth = new Map<string, string>();
  for (const d of old) lastOfMonth.set(d.slice(0, 7), d); // sorted, so the last one wins
  return old.filter((d) => lastOfMonth.get(d.slice(0, 7)) !== d);
}

/**
 * The days a range plots, oldest first, always ending today. 30d: the last 30 days. 1y: the ends
 * of the 11 months before this one. all: month ends from `earliest`'s month.
 */
export function rangeDates(range: NetWorthRange, today: string, earliest: string): string[] {
  if (range === "30d") return Array.from({ length: 30 }, (_, i) => shiftDays(today, i - 29));
  const thisMonth = today.slice(0, 7);
  const dates: string[] = [];
  if (range === "1y") {
    for (let back = 11; back >= 1; back--) dates.push(monthEnd(thisMonth, -back));
  } else {
    for (let end = monthEnd(earliest.slice(0, 7)); end.slice(0, 7) < thisMonth; end = monthEnd(end.slice(0, 7), 1)) dates.push(end);
  }
  return [...dates, today];
}

/** Assets (bank and cash) and debts (cards and loans) of the accounts in `types`; any other id is left out */
export function totalsOf(
  balances: Record<string, number>,
  types: Map<string, AccountType>
): { assets: number; liabilities: number; netWorth: number } {
  let assets = 0;
  let liabilities = 0;
  for (const [id, cents] of Object.entries(balances)) {
    const type = types.get(id);
    if (type === "bank") assets += cents;
    else if (type) liabilities += cents;
  }
  return { assets, liabilities, netWorth: assets - liabilities };
}

/**
 * One point per wanted date. On or after the first recording: the latest recording on or before
 * it. Before that: the rebuilt balances for that day, flagged estimated. A date with neither is
 * skipped.
 */
export function netWorthPoints(
  dates: string[],
  snapshots: Pick<BalanceSnapshot, "date" | "balances">[],
  rebuilt: Map<string, Record<string, number>>,
  types: Map<string, AccountType>
): NetWorthPoint[] {
  const recorded = [...snapshots].sort((a, b) => a.date.localeCompare(b.date));
  const points: NetWorthPoint[] = [];
  for (const date of dates) {
    let balances: Record<string, number> | undefined;
    let estimated = false;
    if (recorded.length > 0 && date >= recorded[0].date) {
      for (const s of recorded) {
        if (s.date > date) break;
        balances = s.balances;
      }
    } else {
      balances = rebuilt.get(date);
      estimated = true;
    }
    if (!balances) continue;
    points.push({ date, ...totalsOf(balances, types), balances, estimated });
  }
  return points;
}
