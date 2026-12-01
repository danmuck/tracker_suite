// Weekly spending limits: which limit applies to a week, and one-off spending against it.
// A week runs Sunday to Saturday, as on the Calendar. Days are yyyy-MM-dd strings.
// Pure: no framework, browser or server imports.

import { salaryRow, stepOn } from "@/lib/finance/datasheet";
import type { FinanceProfileData } from "@/types/finance/datasheet";
import type { ProjectedTransaction } from "@/types/finance/projection";
import type { DaySummary } from "@/types/finance/summary";
import type { WeeklyLimit, WeeklyLimitStep } from "@/types/finance/weekly-limit";

/** The scope of the limit on all day-to-day spending. Category scopes are category names */
export const OVERALL_SCOPE = "_overall";

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function utc(day: string): Date {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** A real calendar day written yyyy-MM-dd */
export function isDay(value: string): boolean {
  return DAY_RE.test(value) && utc(value).toISOString().slice(0, 10) === value;
}

/** The day `delta` days after (or before) `day` */
export function shiftDay(day: string, delta: number): string {
  const at = utc(day);
  at.setUTCDate(at.getUTCDate() + delta);
  return at.toISOString().slice(0, 10);
}

/** The Sunday that starts the week `day` is in */
export function weekStartOf(day: string): string {
  return shiftDay(day, -utc(day).getUTCDay());
}

/** The seven days of the week that starts on `weekStart` */
export function weekDays(weekStart: string): string[] {
  return Array.from({ length: 7 }, (_, i) => shiftDay(weekStart, i));
}

/** `value` as the start of its week when it is a real day, otherwise this week's start */
export function parseWeek(value: string | null | undefined, today: string): string {
  return weekStartOf(value && isDay(value) ? value : today);
}

/** The steps in week order with each `from` moved to its Sunday; the later of two in one week wins */
export function normalizeSteps(steps: WeeklyLimitStep[]): WeeklyLimitStep[] {
  const byWeek = new Map<string, WeeklyLimitStep>();
  for (const s of steps) {
    const from = weekStartOf(s.from);
    byWeek.set(from, { from, cents: s.cents ?? null, percent: s.cents != null ? null : (s.percent ?? null) });
  }
  return [...byWeek.values()].sort((a, b) => a.from.localeCompare(b.from));
}

/** Some change sets an amount or a percent. A list without one limits nothing and is not worth keeping */
export function hasAnyLimit(steps: WeeklyLimitStep[]): boolean {
  return steps.some((s) => s.cents != null || s.percent != null);
}

/** The change in effect for the week starting `weekStart`: the latest one not after it */
export function stepFor(limit: Pick<WeeklyLimit, "steps">, weekStart: string): WeeklyLimitStep | null {
  let found: WeeklyLimitStep | null = null;
  for (const s of limit.steps) {
    if (s.from <= weekStart && (!found || s.from >= found.from)) found = s;
  }
  return found;
}

export interface ResolvedLimit {
  /** Cents for the week; null when there is no limit, or a percent with no take-home pay to apply it to */
  cents: number | null;
  /** The share of take-home pay this came from, when it is a percent */
  percent: number | null;
  /** A percent limit that could not be worked out: the Datasheet has no salary for that week */
  needsPay: boolean;
}

const NO_LIMIT: ResolvedLimit = { cents: null, percent: null, needsPay: false };

/** A week's limit in cents. `weeklyNet` is that week's take-home pay, or null when unknown */
export function limitFor(limit: Pick<WeeklyLimit, "steps">, weekStart: string, weeklyNet: number | null): ResolvedLimit {
  const step = stepFor(limit, weekStart);
  if (!step) return NO_LIMIT;
  if (step.cents != null) return { cents: step.cents, percent: null, needsPay: false };
  if (step.percent == null) return NO_LIMIT;
  if (weeklyNet == null) return { cents: null, percent: step.percent, needsPay: true };
  return { cents: Math.round(step.percent * weeklyNet), percent: step.percent, needsPay: false };
}

/**
 * Weekly take-home pay on `day` from the Datasheet: a year's net pay over 52 weeks, with the
 * salary, 401(k) and health figures in effect that day. Null when no salary applies yet.
 */
export function weeklyNetOn(profile: FinanceProfileData, day: string, periodsPerYear: number): number | null {
  const salary = stepOn(profile.salarySteps, day);
  if (!salary) return null;
  return salaryRow(salary.annualGross, profile, day, periodsPerYear).weeklyNet;
}

export interface WeekRow {
  /** OVERALL_SCOPE or a category name */
  scope: string;
  limit: number | null;
  percent: number | null;
  needsPay: boolean;
  /** One-off purchases dated today or earlier */
  spent: number;
  /** One-off purchases dated after today, at their planned amount */
  expected: number;
  /** limit − spent − expected; negative when over; null without a limit */
  left: number | null;
}

export interface WeekBudget {
  weekStart: string;
  weekEnd: string;
  /** All one-off spending in the week, each purchase once */
  overall: WeekRow;
  /** Categories with a limit this week, by name */
  rows: WeekRow[];
  /** Tags with one-off spending and no limit this week, largest first */
  unlimited: { tag: string; spent: number; expected: number }[];
  /** Recurring bills that fall in the week: shown beside the limit, never counted against it */
  recurring: { spent: number; expected: number };
  /** Some counted purchase has more than one tag, so the rows can add up to more than the overall figure */
  overlaps: boolean;
}

/**
 * What one transaction counts as: a one-off purchase, a recurring bill, or nothing (a transfer,
 * a credit, or one of the engine's own interest lines). `upcoming` = dated after today: counted
 * at its planned amount.
 */
function counted(t: ProjectedTransaction, upcoming: boolean): { cents: number; tags: string[]; recurring: boolean } | null {
  if (t.type !== "debit" || !t.sourceTransactionId) return null;
  const tags = [...new Set(t.categoryTags.map((tag) => tag.trim().toLowerCase()).filter(Boolean))];
  if (tags.length === 0) tags.push("other");
  return { cents: upcoming ? (t.originalAmount ?? t.amount) : t.amount, tags, recurring: !!t.isRecurring };
}

/**
 * One week of limits against that week's one-off purchases. Recurring bills are totalled apart.
 * A purchase adds its full amount to each of its tags (lowercased); one with no tags goes under
 * "other". The overall figure counts each purchase once.
 */
export function weekBudget(
  limits: Pick<WeeklyLimit, "scope" | "steps">[],
  days: Pick<DaySummary, "date" | "transactions">[],
  weekStart: string,
  today: string,
  weeklyNet: number | null
): WeekBudget {
  const inWeek = new Set(weekDays(weekStart));
  const byTag = new Map<string, { spent: number; expected: number }>();
  const total = { spent: 0, expected: 0 };
  const recurring = { spent: 0, expected: 0 };
  let overlaps = false;

  for (const day of days) {
    const date = day.date.slice(0, 10);
    if (!inWeek.has(date)) continue;
    const upcoming = date > today;
    const key = upcoming ? "expected" : "spent";
    for (const t of day.transactions) {
      const c = counted(t, upcoming);
      if (!c) continue;
      if (c.recurring) {
        recurring[key] += c.cents;
        continue;
      }
      total[key] += c.cents;
      if (c.tags.length > 1) overlaps = true;
      for (const tag of c.tags) {
        const sums = byTag.get(tag) ?? { spent: 0, expected: 0 };
        sums[key] += c.cents;
        byTag.set(tag, sums);
      }
    }
  }

  const row = (scope: string, resolved: ResolvedLimit, sums: { spent: number; expected: number }): WeekRow => ({
    scope,
    limit: resolved.cents,
    percent: resolved.percent,
    needsPay: resolved.needsPay,
    spent: sums.spent,
    expected: sums.expected,
    left: resolved.cents == null ? null : resolved.cents - sums.spent - sums.expected,
  });

  let overall = row(OVERALL_SCOPE, NO_LIMIT, total);
  const rows: WeekRow[] = [];
  const limited = new Set<string>();
  for (const limit of limits) {
    const resolved = limitFor(limit, weekStart, weeklyNet);
    if (resolved.cents == null && !resolved.needsPay) continue;
    if (limit.scope === OVERALL_SCOPE) {
      overall = row(OVERALL_SCOPE, resolved, total);
      continue;
    }
    limited.add(limit.scope);
    rows.push(row(limit.scope, resolved, byTag.get(limit.scope) ?? { spent: 0, expected: 0 }));
  }
  rows.sort((a, b) => a.scope.localeCompare(b.scope));

  const unlimited = [...byTag]
    .filter(([tag]) => !limited.has(tag))
    .map(([tag, sums]) => ({ tag, ...sums }))
    .sort((a, b) => b.spent + b.expected - (a.spent + a.expected) || a.tag.localeCompare(b.tag));

  return { weekStart, weekEnd: shiftDay(weekStart, 6), overall, rows, unlimited, recurring, overlaps };
}
