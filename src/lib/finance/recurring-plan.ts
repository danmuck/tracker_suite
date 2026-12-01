// The Budget planner's view of recurring transactions: what each costs per week and per month
// today, how its amount changes over time, and the totals.
// Pure: no framework, browser or server imports.

import { amountOn } from "@/lib/finance/amount-schedule";
import { toDateStr } from "@/lib/finance/dates";
import type { RecurrenceRule, Transaction } from "@/types/finance/transaction";

const WEEKS_PER_YEAR = 52;

/** How many times a year a rule occurs, on average */
export function occurrencesPerYear(rule: Pick<RecurrenceRule, "frequency" | "interval" | "daysOfMonth">): number {
  const interval = Math.max(1, rule.interval || 1);
  switch (rule.frequency) {
    case "daily":
    case "custom": // a custom rule repeats every `interval` days
      return 365 / interval;
    case "weekly":
      return WEEKS_PER_YEAR / interval;
    case "biweekly":
      return 26; // a fixed two-week step, whatever the interval says
    case "semi_monthly":
      return 12 * (rule.daysOfMonth?.length || 2);
    case "monthly":
      return 12 / interval;
    case "annually":
      return 1 / interval;
  }
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** A rule in words: "Monthly on the 5th", "Every 2 weeks on Friday", "Twice a month (1st, 15th)" */
export function cadenceLabel(rule: Pick<RecurrenceRule, "frequency" | "interval" | "dayOfWeek" | "dayOfMonth" | "daysOfMonth">): string {
  const interval = Math.max(1, rule.interval || 1);
  const weekday = rule.dayOfWeek != null && WEEKDAYS[rule.dayOfWeek] ? ` on ${WEEKDAYS[rule.dayOfWeek]}` : "";
  switch (rule.frequency) {
    case "daily":
      return interval > 1 ? `Every ${interval} days` : "Daily";
    case "custom":
      return `Every ${interval} ${interval === 1 ? "day" : "days"}`;
    case "weekly":
      return interval > 1 ? `Every ${interval} weeks${weekday}` : `Weekly${weekday}`;
    case "biweekly":
      return `Every 2 weeks${weekday}`;
    case "semi_monthly": {
      const days = rule.daysOfMonth ?? [];
      if (days.length === 0) return "Twice a month";
      return `${days.length === 2 ? "Twice" : `${days.length} times`} a month (${days.map(ordinal).join(", ")})`;
    }
    case "monthly":
      if (interval > 1) return `Every ${interval} months`;
      return rule.dayOfMonth ? `Monthly on the ${ordinal(rule.dayOfMonth)}` : "Monthly";
    case "annually":
      return interval > 1 ? `Every ${interval} years` : "Yearly";
  }
}

/** Who writes a transaction's amounts: the planner (null), the Datasheet, or a payment plan */
export type ManagedBy = "datasheet" | "payment-plan" | null;

export interface PlanChange {
  /** yyyy-MM-dd */
  effectiveDate: string;
  /** Cents per occurrence from that date */
  amount: number;
}

export type PlanState = "active" | "upcoming" | "ended";

export interface PlanRow {
  tx: Transaction;
  /** Cents per occurrence today (for an upcoming series, on its first day) */
  amount: number;
  /** `amount` spread over a week and a month, by how often the rule occurs */
  perWeek: number;
  perMonth: number;
  managedBy: ManagedBy;
  /** Started and not yet ended counts in the totals */
  state: PlanState;
  /** Every dated amount, starting amount included, in date order; one entry when it never changes */
  changes: PlanChange[];
  /** The first change dated after today */
  next: PlanChange | null;
}

export interface PlanGroupTotals {
  perWeek: number;
  perMonth: number;
}

export interface RecurringPlan {
  income: PlanRow[];
  bills: PlanRow[];
  transfers: PlanRow[];
  totals: {
    income: PlanGroupTotals;
    bills: PlanGroupTotals;
    transfers: PlanGroupTotals;
    /** Income less bills and transfers: what recurring items leave for everything else */
    left: PlanGroupTotals;
  };
}

function rowFor(tx: Transaction, today: string, managedBy: ManagedBy): PlanRow | null {
  const rule = tx.recurrenceRule;
  if (!tx.isRecurring || !rule) return null;
  const start = toDateStr(rule.startDate);
  const end = rule.endDate ? toDateStr(rule.endDate) : null;
  const state: PlanState = end && end < today ? "ended" : start > today ? "upcoming" : "active";

  const steps = (tx.amountSchedule ?? [])
    .map((e) => ({ effectiveDate: toDateStr(e.effectiveDate), amount: e.amount }))
    .sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));
  // A series with no changes has one amount from its start
  const changes: PlanChange[] = steps.length > 0 ? steps : [{ effectiveDate: start, amount: tx.amount }];

  const at = state === "upcoming" ? start : today;
  const amount = amountOn(tx.amount, steps, at);
  const perYear = occurrencesPerYear(rule);
  return {
    tx,
    amount,
    perWeek: Math.round((amount * perYear) / WEEKS_PER_YEAR),
    perMonth: Math.round((amount * perYear) / 12),
    managedBy,
    state,
    changes,
    next: steps.find((s) => s.effectiveDate > today && s.effectiveDate > start) ?? null,
  };
}

/**
 * The recurring transactions as a plan: income, bills and transfers, each list active first, then
 * upcoming, then ended, largest first. Totals count active rows only.
 */
export function recurringPlan(
  transactions: Transaction[],
  today: string,
  managed: { datasheet: Iterable<string>; paymentPlan: Iterable<string> }
): RecurringPlan {
  const datasheet = new Set(managed.datasheet);
  const paymentPlan = new Set(managed.paymentPlan);
  const order: Record<PlanState, number> = { active: 0, upcoming: 1, ended: 2 };
  const groups: Record<Transaction["type"], PlanRow[]> = { credit: [], debit: [], transfer: [] };

  for (const tx of transactions) {
    const row = rowFor(tx, today, datasheet.has(tx._id) ? "datasheet" : paymentPlan.has(tx._id) ? "payment-plan" : null);
    if (row) groups[tx.type].push(row);
  }
  const sorted = (rows: PlanRow[]) =>
    rows.sort((a, b) => order[a.state] - order[b.state] || b.perMonth - a.perMonth || a.tx.description.localeCompare(b.tx.description));
  const sum = (rows: PlanRow[]): PlanGroupTotals =>
    rows
      .filter((r) => r.state === "active")
      .reduce((t, r) => ({ perWeek: t.perWeek + r.perWeek, perMonth: t.perMonth + r.perMonth }), { perWeek: 0, perMonth: 0 });

  const income = sum(groups.credit);
  const bills = sum(groups.debit);
  const transfers = sum(groups.transfer);
  return {
    income: sorted(groups.credit),
    bills: sorted(groups.debit),
    transfers: sorted(groups.transfer),
    totals: {
      income,
      bills,
      transfers,
      left: {
        perWeek: income.perWeek - bills.perWeek - transfers.perWeek,
        perMonth: income.perMonth - bills.perMonth - transfers.perMonth,
      },
    },
  };
}
