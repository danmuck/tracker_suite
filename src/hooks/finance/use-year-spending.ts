"use client";

import useSWR from "swr";
import { fetcher } from "@/hooks/request";
import { FINANCE_SWR } from "@/hooks/finance/swr-options";
import type { MonthSpending } from "@/types/finance/summary";

/** A calendar year of purchases by month and category (spent, and expected for what is still to come) */
export function useYearSpending(year: number) {
  const { data, error, isLoading } = useSWR(`/api/summary/spending?year=${year}`, fetcher, FINANCE_SWR);
  // Only this year's answer: while another year loads, no months are shown
  const months = data?.data?.year === year ? (data.data.months as MonthSpending[]) : [];
  return { months, isLoading, isError: !!error };
}
