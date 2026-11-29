// Goal figures: progress, whether a goal is reached, and the first projected day it is.
// Pure: no framework, browser or server imports.

import type { Goal, GoalKind, GoalStatus } from "@/types/finance/goal";

/** Bank and cash accounts save toward a balance; cards and loans pay down to nothing owed */
export function goalKind(accountType: "bank" | "credit_card" | "debt"): GoalKind {
  return accountType === "bank" ? "save" : "payoff";
}

/** The balance (the amount owed, for payoff) meets the target */
export function isReached(goal: Pick<Goal, "kind" | "targetCents">, balance: number): boolean {
  return goal.kind === "save" ? balance >= goal.targetCents : balance <= 0;
}

/** 0..1 from the balance the goal started at toward its target */
export function goalProgress(goal: Pick<Goal, "kind" | "targetCents" | "startCents">, balance: number): number {
  if (isReached(goal, balance)) return 1;
  const span = goal.kind === "save" ? goal.targetCents - goal.startCents : goal.startCents;
  if (span <= 0) return 1;
  const done = goal.kind === "save" ? balance - goal.startCents : goal.startCents - balance;
  return Math.min(1, Math.max(0, done / span));
}

/**
 * The first day whose end-of-day balance meets the target; `days` are in date order.
 * Null when no day does, or the account is not in the projection (an archived account).
 */
export function firstReached(
  goal: Pick<Goal, "kind" | "targetCents" | "accountId">,
  days: { date: string; balances: Record<string, number> }[]
): string | null {
  for (const day of days) {
    const balance = day.balances[goal.accountId];
    if (balance !== undefined && isReached(goal, balance)) return day.date.slice(0, 10);
  }
  return null;
}

const DAY_MS = 86_400_000;
const utcDay = (date: string) => Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));

/** A goal's status from today's balance and the projected day it is reached (null = not within the horizon) */
export function goalStatus(goal: Goal, currentCents: number, reachedOn: string | null): GoalStatus {
  const reached = isReached(goal, currentCents);
  const progress = goalProgress(goal, currentCents);
  if (reached) return { currentCents, progress, reached, reachedOn: null, onTrack: null, lateDays: null };
  if (!goal.targetDate) return { currentCents, progress, reached, reachedOn, onTrack: null, lateDays: null };
  const onTrack = reachedOn != null && reachedOn <= goal.targetDate;
  const lateDays = !onTrack && reachedOn != null ? Math.round((utcDay(reachedOn) - utcDay(goal.targetDate)) / DAY_MS) : null;
  return { currentCents, progress, reached, reachedOn, onTrack, lateDays };
}
