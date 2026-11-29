"use client";

import useSWR from "swr";
import { fetcher, send } from "@/hooks/request";
import { FINANCE_SWR } from "@/hooks/finance/swr-options";
import type { Budget } from "@/types/finance/budget";

export function useBudgets() {
  const { data, error, isLoading } = useSWR("/api/budgets", fetcher, FINANCE_SWR);
  return {
    budgets: (data?.data || []) as Budget[],
    isLoading,
    isError: !!error,
  };
}

/** From month `from` (yyyy-MM) onward the category's target is `cents`; null removes it from then on. */
export async function setBudgetTarget(category: string, from: string, cents: number | null): Promise<void> {
  await send(`/api/budgets/${encodeURIComponent(category)}`, "PUT", { from, cents });
}
