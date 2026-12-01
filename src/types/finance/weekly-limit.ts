/**
 * One dated change to a weekly limit: from the week that starts on `from`, the limit is a fixed
 * amount or a share of weekly take-home pay. Both null = no limit from that week on.
 */
export interface WeeklyLimitStep {
  /** yyyy-MM-dd, a Sunday: the first week this applies to */
  from: string;
  /** Positive integer cents per week, or null */
  cents: number | null;
  /** Share of weekly take-home pay (0.15 = 15%), or null. Never set together with `cents` */
  percent: number | null;
}

/** A weekly spending limit, kept as dated changes so past weeks keep theirs */
export interface WeeklyLimit {
  _id: string;
  /** OVERALL_SCOPE for all day-to-day spending, or a category name in lowercase */
  scope: string;
  /** Sorted by `from`, at most one entry per week */
  steps: WeeklyLimitStep[];
  createdAt: string;
  updatedAt: string;
}
