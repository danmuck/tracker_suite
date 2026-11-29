"use client";

import useSWR from "swr";
import { fetcher } from "@/hooks/request";
import { FINANCE_SWR } from "@/hooks/finance/swr-options";
import type { NetWorthData, NetWorthRange } from "@/types/finance/net-worth";

/** Assets, debts and net worth over a range; the part before balances were recorded is estimated */
export function useNetWorth(range: NetWorthRange) {
  // The answer may rebuild years of history, so it is not refetched just because the window was focused
  const { data, error, isLoading } = useSWR(`/api/net-worth?range=${range}`, fetcher, { ...FINANCE_SWR, revalidateOnFocus: false, keepPreviousData: true });
  return {
    netWorth: data?.data as NetWorthData | undefined,
    isLoading,
    isError: !!error,
  };
}
