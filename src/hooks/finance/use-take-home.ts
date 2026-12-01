"use client";

import { useCallback } from "react";
import { useFinanceProfile } from "@/hooks/finance/use-finance-profile";
import { useTransactions } from "@/hooks/finance/use-transactions";
import { getPeriodsPerYear } from "@/lib/finance/tax-calculator";
import { weeklyNetOn } from "@/lib/finance/weekly-budget";

/**
 * Weekly take-home pay from the Datasheet, for any day: `weeklyNet(day)` is in cents, or null
 * when no salary applies that day (or the profile has not loaded). The pay cycle comes from the
 * linked Salary transaction, as on the Datasheet.
 */
export function useTakeHome() {
  const { profile, isLoading } = useFinanceProfile();
  const { transactions: recurring } = useTransactions({ isRecurring: true, limit: 200 });
  const salary = recurring.find((t) => t._id === profile?.salaryTransactionId);
  const periodsPerYear = getPeriodsPerYear(salary?.recurrenceRule?.frequency ?? "biweekly");

  const weeklyNet = useCallback(
    (day: string) => (profile ? weeklyNetOn(profile, day, periodsPerYear) : null),
    [profile, periodsPerYear]
  );
  return { weeklyNet, isLoading };
}
