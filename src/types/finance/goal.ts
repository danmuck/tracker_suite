/** Reach a balance (bank / cash accounts) or owe nothing (cards and loans) */
export type GoalKind = "save" | "payoff";

/** A target for one account. At most one goal per account */
export interface Goal {
  _id: string;
  name: string;
  accountId: string;
  /** Set from the account's type when the goal is created */
  kind: GoalKind;
  /** Cents. save: the balance to reach; payoff: always 0 */
  targetCents: number;
  /** The account balance when the goal was created (the amount owed, for payoff) */
  startCents: number;
  /** yyyy-MM-dd, the day it was created */
  startDate: string;
  /** yyyy-MM-dd, optional deadline */
  targetDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalStatus {
  /** The account balance today (the amount owed, for payoff) */
  currentCents: number;
  /** 0..1, from the starting balance toward the target */
  progress: number;
  /** Today's balance meets the target */
  reached: boolean;
  /** yyyy-MM-dd: the first projected day whose end-of-day balance meets the target. Null when already reached, or never within the horizon */
  reachedOn: string | null;
  /** Null when reached or without a target date */
  onTrack: boolean | null;
  /** Days past the target date, when not on track and the date is known */
  lateDays: number | null;
}

export type GoalWithStatus = Goal & { status: GoalStatus; accountName: string };
