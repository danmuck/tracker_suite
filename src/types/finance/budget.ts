/** One dated change: from this month on, the target is `cents` */
export interface BudgetTarget {
  /** yyyy-MM: the first month this applies to */
  from: string;
  /** Positive integer cents; null = no target from this month on */
  cents: number | null;
}

/** A category's monthly spending target, kept as dated changes so past months keep theirs */
export interface Budget {
  _id: string;
  /** Category name, lowercase, as in transaction categoryTags */
  category: string;
  /** Sorted by `from`, at most one entry per month */
  targets: BudgetTarget[];
  createdAt: string;
  updatedAt: string;
}
