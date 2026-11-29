"use client";

import { useState } from "react";
import Link from "next/link";
import { ChartCard } from "@/components/chart-card";
import { LoadingState } from "@/components/loading-state";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useBudgets } from "@/hooks/finance/use-budgets";
import { useYearSpending } from "@/hooks/finance/use-year-spending";
import { targetFor } from "@/lib/finance/budget";
import { localTodayStr } from "@/lib/finance/dates";
import { cn } from "@/lib/utils";
import { monthShort, wholeDollars } from "./format";
import { YearNav } from "./year-nav";

/** Each month of a year against its budgets: spent / target per category */
export function BudgetSection() {
  const today = localTodayStr();
  const thisMonth = today.slice(0, 7);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const { months: allMonths, isLoading, isError } = useYearSpending(year);
  const { budgets, isLoading: budgetsLoading, isError: budgetsError } = useBudgets();

  // Months before the first budget of the year are left out: they would be empty columns
  const firstBudgeted = allMonths.findIndex((m) => budgets.some((b) => targetFor(b, m.month) != null));
  const months = firstBudgeted < 0 ? [] : allMonths.slice(firstBudgeted);
  const rows = budgets
    .map((b) => ({ category: b.category, targets: months.map((m) => targetFor(b, m.month)) }))
    .filter((r) => r.targets.some((t) => t != null))
    .sort((a, b) => a.category.localeCompare(b.category));
  const loading = (isLoading && allMonths.length === 0) || budgetsLoading;

  return (
    <div className="space-y-6">
      <YearNav year={year} onChange={setYear} />

      {loading ? (
        <LoadingState variant="chart" />
      ) : (isError && allMonths.length === 0) || budgetsError ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Could not load budgets. Try again.</p>
      ) : budgets.length === 0 ? (
        <div className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="text-sm text-muted-foreground">No budgets yet. Set a monthly target for a category to see it here.</p>
          <Button asChild variant="outline"><Link href="/finance/budget">Go to Budget</Link></Button>
        </div>
      ) : rows.length === 0 ? (
        <p className="py-12 text-center text-sm text-muted-foreground">No category had a budget in {year}.</p>
      ) : (
        <ChartCard title="Spent against budget" description="Spent / target for each month. Red means over. Months still to come show what is scheduled.">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Category</TableHead>
                {months.map((m) => (
                  <TableHead key={m.month} className={cn("text-right", m.month === thisMonth && "text-foreground")}>{monthShort(m.month)}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.category}>
                  <TableCell className="capitalize">{r.category}</TableCell>
                  {months.map((m, i) => {
                    const target = r.targets[i];
                    if (target == null) return <TableCell key={m.month} />;
                    const future = m.month > thisMonth;
                    const amount = future ? m.expectedByTag[r.category] ?? 0 : m.spentByTag[r.category] ?? 0;
                    const over = !future && amount > target;
                    return (
                      <TableCell key={m.month} className={cn("whitespace-nowrap text-right font-mono text-xs tabular-nums", future && "text-muted-foreground/70")}>
                        <span className={cn(over && "font-semibold text-red-600 dark:text-red-400")}>{wholeDollars(amount)}</span>
                        <span className="text-muted-foreground"> / {wholeDollars(target)}</span>
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
              <TableRow className="border-t-2">
                <TableCell className="font-medium">Budgeted</TableCell>
                {months.map((m, i) => {
                  const total = rows.reduce((acc, r) => acc + (r.targets[i] ?? 0), 0);
                  return (
                    <TableCell key={m.month} className="text-right font-mono text-xs font-medium tabular-nums">
                      {rows.some((r) => r.targets[i] != null) ? wholeDollars(total) : ""}
                    </TableCell>
                  );
                })}
              </TableRow>
            </TableBody>
          </Table>
        </ChartCard>
      )}
    </div>
  );
}
