"use client";

import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartCard } from "@/components/chart-card";
import { LoadingState } from "@/components/loading-state";
import { StatTile } from "@/components/stat-tile";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ReportsPanel } from "@/components/finance/reports-panel";
import { useCategories } from "@/hooks/finance/use-categories";
import { useYearSpending } from "@/hooks/finance/use-year-spending";
import { localTodayStr } from "@/lib/finance/dates";
import { formatCurrency } from "@/lib/finance/formatters";
import type { MonthSpending } from "@/types/finance/summary";
import { axisDollars, monthShort } from "./format";
import { YearNav } from "./year-nav";
import { OverviewSection } from "@/components/finance/overview-section";

const FALLBACK_COLOR = "#94a3b8";
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

interface CategoryRow {
  category: string;
  color: string;
  spent: number;
  expected: number;
  /** Mean over the months of this year that have ended; null when none has */
  average: number | null;
  /** The last ended month against the one before; null without two ended months */
  change: number | null;
}

function categoryRows(months: MonthSpending[], thisMonth: string, colors: Map<string, string>): CategoryRow[] {
  const ended = months.filter((m) => m.month < thisMonth);
  const names = new Set(months.flatMap((m) => [...Object.keys(m.spentByTag), ...Object.keys(m.expectedByTag)]));
  return [...names]
    .map((category) => {
      const of = (m: MonthSpending) => m.spentByTag[category] ?? 0;
      return {
        category,
        color: colors.get(category) ?? FALLBACK_COLOR,
        spent: sum(months.map(of)),
        expected: sum(months.map((m) => m.expectedByTag[category] ?? 0)),
        average: ended.length ? Math.round(sum(ended.map(of)) / ended.length) : null,
        change: ended.length >= 2 ? of(ended.at(-1)!) - of(ended.at(-2)!) : null,
      };
    })
    .sort((a, b) => b.spent + b.expected - (a.spent + a.expected) || a.category.localeCompare(b.category));
}

type BarRow = { month: string; label: string } & Record<string, number | string>;

function MonthTooltip({ active, payload, rows }: { active?: boolean; payload?: { payload: BarRow }[]; rows: CategoryRow[] }) {
  const row = active ? payload?.[0]?.payload : undefined;
  if (!row) return null;
  const lines = rows
    .map((r) => ({ ...r, spentIn: Number(row[r.category] ?? 0), expectedIn: Number(row[`${r.category}__expected`] ?? 0) }))
    .filter((r) => r.spentIn || r.expectedIn);
  return (
    <div className="rounded-lg border bg-background px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium">{row.label}</p>
      {lines.length === 0 && <p className="text-muted-foreground">Nothing spent</p>}
      {lines.map((r) => (
        <p key={r.category} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 capitalize text-muted-foreground">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: r.color }} />
            {r.category}
          </span>
          <span className="font-mono tabular-nums">
            {r.spentIn > 0 && formatCurrency(r.spentIn)}
            {r.expectedIn > 0 && <span className="text-muted-foreground">{r.spentIn > 0 ? " + " : ""}{formatCurrency(r.expectedIn)} expected</span>}
          </span>
        </p>
      ))}
    </div>
  );
}

/** A year of spending by month and category, then the period charts */
export function SpendingSection() {
  const today = localTodayStr();
  const thisMonth = today.slice(0, 7);
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const { months, isLoading, isError } = useYearSpending(year);
  const { categories } = useCategories();

  const colors = useMemo(() => new Map(categories.map((c) => [c.name.toLowerCase(), c.color])), [categories]);
  const rows = useMemo(() => categoryRows(months, thisMonth, colors), [months, thisMonth, colors]);
  const bars: BarRow[] = months.map((m) => ({
    month: m.month,
    label: `${monthShort(m.month)} ${year}`,
    ...m.spentByTag,
    ...Object.fromEntries(Object.entries(m.expectedByTag).map(([tag, cents]) => [`${tag}__expected`, cents])),
  }));
  const config: ChartConfig = Object.fromEntries(rows.map((r) => [r.category, { label: r.category, color: r.color }]));

  const spent = sum(months.map((m) => m.spent));
  const expected = sum(months.map((m) => m.expected));
  const ended = months.filter((m) => m.month < thisMonth);
  const money = (cents: number | null) => (cents == null ? "—" : formatCurrency(cents));

  return (
    <div className="space-y-6">
      <YearNav year={year} onChange={setYear} />

      {isLoading && months.length === 0 ? (
        <LoadingState variant="chart" />
      ) : isError && months.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Could not load spending. Try again.</p>
      ) : (
        <>
          <OverviewSection id="reports.spending">
            <div className="grid gap-4 sm:grid-cols-3">
              <StatTile label="Spent" value={formatCurrency(spent)} sub={`Purchases in ${year} so far`} />
              <StatTile label="Still expected" value={formatCurrency(expected)} sub="Scheduled for the rest of the year" />
              <StatTile
                label="Monthly average"
                value={ended.length ? formatCurrency(Math.round(sum(ended.map((m) => m.spent)) / ended.length)) : "—"}
                sub={ended.length ? `Over ${ended.length} finished ${ended.length === 1 ? "month" : "months"}` : "No finished month yet"}
              />
            </div>
          </OverviewSection>

          <ChartCard title="Spending by month" description="Purchases by category. Lighter bars are scheduled and still to come. A purchase with two categories counts under both.">
            {rows.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">No purchases in {year}.</p>
            ) : (
              <ChartContainer config={config} className="h-[300px] w-full">
                <BarChart data={bars} margin={{ left: 4, right: 12, top: 8 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="month" tickFormatter={monthShort} tick={{ fontSize: 11 }} />
                  <YAxis tickFormatter={axisDollars} tick={{ fontSize: 11 }} width={52} />
                  <ChartTooltip content={<MonthTooltip rows={rows} />} />
                  {rows.map((r) => (
                    <Bar key={r.category} dataKey={r.category} stackId="month" fill={r.color} isAnimationActive={false} />
                  ))}
                  {rows.map((r) => (
                    <Bar key={`${r.category}__expected`} dataKey={`${r.category}__expected`} stackId="month" fill={r.color} fillOpacity={0.35} isAnimationActive={false} />
                  ))}
                </BarChart>
              </ChartContainer>
            )}
          </ChartCard>

          {rows.length > 0 && (
            <ChartCard title="By category" description="The average covers finished months. Change compares the last finished month with the one before.">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Category</TableHead>
                    <TableHead className="text-right">Spent</TableHead>
                    <TableHead className="text-right">Monthly average</TableHead>
                    <TableHead className="text-right">Change</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.category}>
                      <TableCell>
                        <span className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: r.color }} />
                          <span className="capitalize">{r.category}</span>
                        </span>
                      </TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{formatCurrency(r.spent)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums">{money(r.average)}</TableCell>
                      <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                        {r.change == null ? "—" : r.change === 0 ? "No change" : `${r.change > 0 ? "+" : "−"}${formatCurrency(Math.abs(r.change))}`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ChartCard>
          )}
        </>
      )}

      <div className="space-y-4 border-t pt-6">
        <div>
          <h2 className="text-base font-semibold">Income and expenses</h2>
          <p className="text-sm text-muted-foreground">One week, month or year across all accounts.</p>
        </div>
        <ReportsPanel />
      </div>
    </div>
  );
}
