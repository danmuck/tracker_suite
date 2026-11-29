import { ProjectedTransaction } from "./projection";

export type SummaryView = "weekly" | "monthly" | "annual";

export interface DaySummary {
  date: string;
  transactions: ProjectedTransaction[];
  balances: Record<string, number>;
  totalCredits: number;
  totalDebits: number;
}

/** One calendar month of purchases the user entered (cents). Totals count each purchase once; by-tag maps may overlap */
export interface MonthSpending {
  /** yyyy-MM */
  month: string;
  /** Dated today or earlier */
  spent: number;
  /** Dated after today, at the planned amount */
  expected: number;
  spentByTag: Record<string, number>;
  expectedByTag: Record<string, number>;
}

export interface MonthSummary {
  month: number; // 0-11
  year: number;
  label: string;
  totalCredits: number;
  totalDebits: number;
  transactionCount: number;
  balances: Record<string, number>;
}

export interface SummaryResult {
  view: SummaryView;
  period: {
    start: string;
    end: string;
    label: string;
  };
  days?: DaySummary[];
  months?: MonthSummary[];
  totals: {
    income: number;
    expenses: number;
    net: number;
    /** Payments into loan / debt accounts (cents). Transfers, so not part of expenses or net. */
    loanPayments: number;
    /** Expenses plus loan payments, with loan interest counted once (cents) */
    totalOut: number;
  };
  categoryBreakdown: Array<{
    category: string;
    amount: number;
    percentage: number;
  }>;
}
