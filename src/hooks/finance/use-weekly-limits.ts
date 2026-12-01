"use client";

import useSWR from "swr";
import { fetcher, send } from "@/hooks/request";
import { FINANCE_SWR } from "@/hooks/finance/swr-options";
import type { WeeklyLimit, WeeklyLimitStep } from "@/types/finance/weekly-limit";

export function useWeeklyLimits() {
  const { data, error, isLoading } = useSWR("/api/weekly-limits", fetcher, FINANCE_SWR);
  return {
    limits: (data?.data || []) as WeeklyLimit[],
    isLoading,
    isError: !!error,
  };
}

/** Replaces a limit's whole list of dated changes; a list with no amount or percent removes the limit. */
export async function saveWeeklyLimit(scope: string, steps: WeeklyLimitStep[]): Promise<void> {
  await send(`/api/weekly-limits/${encodeURIComponent(scope)}`, "PUT", { steps });
}
