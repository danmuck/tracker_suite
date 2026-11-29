"use client";

import useSWR from "swr";
import { fetcher, send } from "@/hooks/request";
import { FINANCE_SWR } from "@/hooks/finance/swr-options";
import type { GoalWithStatus } from "@/types/finance/goal";

export interface GoalInput {
  name: string;
  /** Dollars; only a savings goal has one */
  targetDollars?: number;
  /** yyyy-MM-dd, or null for none */
  targetDate: string | null;
}

export function useGoals() {
  // Each answer runs a long projection, so it is not refetched just because the window was focused
  const { data, error, isLoading } = useSWR("/api/goals", fetcher, { ...FINANCE_SWR, revalidateOnFocus: false });
  return {
    goals: (data?.data || []) as GoalWithStatus[],
    isLoading,
    isError: !!error,
  };
}

export async function createGoal(accountId: string, input: GoalInput): Promise<void> {
  await send("/api/goals", "POST", { accountId, ...input });
}

export async function updateGoal(id: string, input: GoalInput): Promise<void> {
  await send(`/api/goals/${encodeURIComponent(id)}`, "PUT", input);
}

export async function deleteGoal(id: string): Promise<void> {
  await send(`/api/goals/${encodeURIComponent(id)}`, "DELETE");
}
