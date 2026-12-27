import type { Transaction } from "@/types/finance/transaction";

export type AccountType = "bank" | "credit_card" | "debt";

export interface Account {
  _id: string;
  name: string;
  type: AccountType;
  balance: number; // cents
  creditLimit?: number; // cents, credit_card only
  isLoan?: boolean; // debt only
  linkedAccountId?: string; // ref to bank account for loan disbursement
  currency: string;
  notes?: string;
  isCash?: boolean;
  isArchived?: boolean;
  apr?: number; // fraction
  minimumPayment?: number; // cents
  paymentTransactionId?: string;
  subLoans?: { name: string; balance: number; apr: number }[]; // cents, fraction
  rap?: { enabled: boolean; autoSchedule: boolean; recertDate: string; dependents: number };
  createdAt: string;
  updatedAt: string;
}

export interface AccountFormData {
  name: string;
  type: AccountType;
  balance: number; // dollars for form input
  creditLimit?: number;
  isLoan?: boolean;
  linkedAccountId?: string;
  /** Create only: deposit the loan amount into the linked bank account */
  depositFunds?: boolean;
  currency?: string;
  notes?: string;
  apr?: number | null; // percent in the form (6.5), null clears
  minimumPayment?: number | null; // dollars, null clears
}

/** What happens to the other accounts' balances when an account's transfers are deleted with it */
export type DeleteBalances = "keep" | "reverse";

/** What deleting an account would do */
export interface AccountDeletePreview {
  /** Recurring transactions that have not ended, and one-time ones dated after today */
  active: Transaction[];
  /** The other transactions deleted with the account */
  pastCount: number;
  /** Other accounts' balances (cents) now and after `reverse`; empty when both options do the same */
  balanceChanges: { accountId: string; name: string; currency: string; before: number; after: number }[];
  /** A recurring transfer may have posted payments, which `reverse` does not undo */
  recurringKept: boolean;
}
