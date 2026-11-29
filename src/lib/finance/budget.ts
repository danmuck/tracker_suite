// Budget figures: which target applies to a month, and spent / expected / left per category.
// Pure: no framework, browser or server imports.

import type { Budget, BudgetTarget } from "@/types/finance/budget";
import type { ProjectedTransaction } from "@/types/finance/projection";
import type { DaySummary, MonthSpending } from "@/types/finance/summary";

/** The target for a month (yyyy-MM): the latest change not after it. Null = not budgeted that month */
export function targetFor(budget: Pick<Budget, "targets">, month: string): number | null {
  let cents: number | null = null;
  let latest = "";
  for (const t of budget.targets) {
    if (t.from <= month && t.from >= latest) {
      latest = t.from;
      cents = t.cents;
    }
  }
  return cents;
}

/** The list after "from this month the target is `cents`": same-month entry replaced, later ones dropped */
export function withTarget(targets: BudgetTarget[], from: string, cents: number | null): BudgetTarget[] {
  return [...targets.filter((t) => t.from < from), { from, cents }].sort((a, b) => a.from.localeCompare(b.from));
}

/** Some change sets an amount. A list without one budgets nothing and is not worth keeping */
export function hasAnyTarget(targets: BudgetTarget[]): boolean {
  return targets.some((t) => t.cents != null);
}

export interface BudgetRow {
  category: string;
  target: number;
  /** Purchases dated today or earlier */
  spent: number;
  /** Purchases dated after today, at their planned amount */
  expected: number;
  /** target − spent − expected; negative when over */
  left: number;
}

export interface UnbudgetedRow {
  tag: string;
  spent: number;
  expected: number;
}

export interface BudgetMonth {
  /** Categories with a target this month, by name */
  rows: BudgetRow[];
  /** Tags with spending and no target this month, largest first */
  unbudgeted: UnbudgetedRow[];
  /** Budgeted categories only; each purchase once, whatever its tags */
  totals: { budgeted: number; spent: number; expected: number; left: number };
  /** Purchases with no budgeted tag, each once */
  unbudgetedTotal: { spent: number; expected: number };
  /** Some counted purchase has more than one tag, so rows can add up to more than the totals */
  overlaps: boolean;
}

/**
 * What one transaction counts as spending, or null when it is not a purchase the user entered
 * (a transfer, a credit, or one of the engine's own interest lines). The one rule Budget and
 * Reports share. `upcoming` = dated after today: counted at its planned amount, as expected.
 */
function countedDebit(t: ProjectedTransaction, upcoming: boolean): { cents: number; tags: string[] } | null {
  if (t.type !== "debit" || !t.sourceTransactionId) return null;
  const tags = [...new Set(t.categoryTags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))];
  if (tags.length === 0) tags.push("other");
  return { cents: upcoming ? (t.originalAmount ?? t.amount) : t.amount, tags };
}

/**
 * Spending per calendar month for the days given, in date order. Totals count each purchase
 * once; the by-tag maps put its full amount under each of its tags.
 */
export function spendingByMonth(days: Pick<DaySummary, "date" | "transactions">[], today: string): MonthSpending[] {
  const months = new Map<string, MonthSpending>();
  for (const day of days) {
    const date = day.date.slice(0, 10);
    const key = date.slice(0, 7);
    let month = months.get(key);
    if (!month) {
      month = { month: key, spent: 0, expected: 0, spentByTag: {}, expectedByTag: {} };
      months.set(key, month);
    }
    const upcoming = date > today;
    for (const t of day.transactions) {
      const counted = countedDebit(t, upcoming);
      if (!counted) continue;
      const byTag = upcoming ? month.expectedByTag : month.spentByTag;
      if (upcoming) month.expected += counted.cents;
      else month.spent += counted.cents;
      for (const tag of counted.tags) byTag[tag] = (byTag[tag] ?? 0) + counted.cents;
    }
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/**
 * One month of budgets against that month's purchases.
 * Counts only debits the user entered: transfers, credits and the engine's own interest lines are left out.
 * A purchase adds its full amount to each of its tags (lowercased); one with no tags goes under "other".
 */
export function budgetMonth(
  budgets: Budget[],
  days: Pick<DaySummary, "date" | "transactions">[],
  month: string,
  today: string
): BudgetMonth {
  const targets = new Map<string, number>();
  for (const b of budgets) {
    const cents = targetFor(b, month);
    if (cents != null) targets.set(b.category.toLowerCase(), cents);
  }

  const byTag = new Map<string, { spent: number; expected: number }>();
  const totals = { budgeted: 0, spent: 0, expected: 0, left: 0 };
  const unbudgetedTotal = { spent: 0, expected: 0 };
  let overlaps = false;

  for (const day of days) {
    if (!day.date.startsWith(month)) continue;
    const upcoming = day.date > today;
    for (const t of day.transactions) {
      const counted = countedDebit(t, upcoming);
      if (!counted) continue;
      const { cents, tags } = counted;
      const key = upcoming ? "expected" : "spent";
      if (tags.length > 1) overlaps = true;

      for (const tag of tags) {
        const sums = byTag.get(tag) ?? { spent: 0, expected: 0 };
        sums[key] += cents;
        byTag.set(tag, sums);
      }
      if (tags.some((tag) => targets.has(tag))) totals[key] += cents;
      else unbudgetedTotal[key] += cents;
    }
  }

  const rows: BudgetRow[] = [...targets]
    .map(([category, target]) => {
      const { spent, expected } = byTag.get(category) ?? { spent: 0, expected: 0 };
      return { category, target, spent, expected, left: target - spent - expected };
    })
    .sort((a, b) => a.category.localeCompare(b.category));

  const unbudgeted: UnbudgetedRow[] = [...byTag]
    .filter(([tag]) => !targets.has(tag))
    .map(([tag, sums]) => ({ tag, ...sums }))
    .sort((a, b) => b.spent + b.expected - (a.spent + a.expected) || a.tag.localeCompare(b.tag));

  totals.budgeted = rows.reduce((sum, r) => sum + r.target, 0);
  totals.left = totals.budgeted - totals.spent - totals.expected;
  return { rows, unbudgeted, totals, unbudgetedTotal, overlaps };
}
