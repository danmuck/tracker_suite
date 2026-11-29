import type { AccountType } from "./account";

export type NetWorthRange = "30d" | "1y" | "all";

/** Every active account's balance at the end of one day the app was used */
export interface BalanceSnapshot {
  _id: string;
  /** yyyy-MM-dd, the local day */
  date: string;
  /** accountId -> cents (the amount owed, for cards and loans) */
  balances: Record<string, number>;
  createdAt: string;
  updatedAt: string;
}

export interface NetWorthPoint {
  /** yyyy-MM-dd */
  date: string;
  assets: number;
  liabilities: number;
  netWorth: number;
  balances: Record<string, number>;
  /** Rebuilt from transactions, from before balances were recorded */
  estimated: boolean;
}

export interface NetWorthData {
  /** Oldest first */
  points: NetWorthPoint[];
  /** The oldest recorded day */
  firstRecorded: string | null;
  accounts: { _id: string; name: string; type: AccountType; isArchived: boolean }[];
}
