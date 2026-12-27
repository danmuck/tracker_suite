"use client";

import { Suspense, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { AlignVerticalJustifyStart, ChevronLeft, ChevronRight, CircleAlert, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { LoadingState } from "@/components/loading-state";
import { StatTile } from "@/components/stat-tile";
import { MonthGrid, type WeekEndTotals } from "@/components/finance/calendar/month-grid";
import { DaySheet } from "@/components/finance/calendar/day-sheet";
import { WeekEndSheet } from "@/components/finance/calendar/week-end-sheet";
import { useAccounts } from "@/hooks/finance/use-accounts";
import { useCategories } from "@/hooks/finance/use-categories";
import { useSummary } from "@/hooks/finance/use-summary";
import { useQueryParam } from "@/hooks/use-query-param";
import { bankBalance, creditPosition, creditUtilization, monthWeeks, parseMonth, shiftMonth, weekEndDate } from "@/lib/finance/calendar";
import { localTodayStr } from "@/lib/finance/dates";
import { formatCurrency, parseDate } from "@/lib/finance/formatters";
import type { DaySummary } from "@/types/finance/summary";
import { OverviewSection } from "@/components/finance/overview-section";

export default function FinanceCalendarPage() {
  return (
    <Suspense fallback={<LoadingState variant="cards" />}>
      <CalendarContent />
    </Suspense>
  );
}

function CalendarContent() {
  const today = localTodayStr();
  const thisMonth = today.slice(0, 7);
  const [monthParam, setMonthParam] = useQueryParam("month");
  const month = parseMonth(monthParam, today);
  const [selected, setSelected] = useState<string | null>(null);
  /** The Saturday whose account balances are open, yyyy-MM-dd */
  const [selectedWeekEnd, setSelectedWeekEnd] = useState<string | null>(null);

  const controls = useRef<HTMLDivElement>(null);

  const monthDate = useMemo(() => parseDate(`${month}-01`), [month]);
  const { summary, isLoading, isError } = useSummary("monthly", monthDate);
  // The last week usually ends on a Saturday in the next month; its closing totals come from there
  const nextMonth = shiftMonth(month, 1);
  const nextMonthDate = useMemo(() => parseDate(`${nextMonth}-01`), [nextMonth]);
  const { summary: nextSummary } = useSummary("monthly", nextMonthDate);
  // Archived accounts too, so old transactions still show their account names
  const { accounts } = useAccounts(undefined, { includeArchived: true });
  const { categories } = useCategories();

  // Only this month's answer: while the next month loads the grid shows empty days, not last month's
  const current = summary?.period.start.slice(0, 7) === month ? summary : undefined;
  const days = useMemo(() => {
    const map: Record<string, DaySummary> = {};
    for (const d of current?.days ?? []) map[d.date.slice(0, 10)] = d;
    return map;
  }, [current]);

  /** Each account's end-of-day balance, by day, for this month and the next */
  const balances = useMemo(() => {
    const next = nextSummary?.period.start.slice(0, 7) === nextMonth ? nextSummary : undefined;
    const map: Record<string, Record<string, number>> = {};
    for (const d of [...(current?.days ?? []), ...(next?.days ?? [])]) map[d.date.slice(0, 10)] = d.balances;
    return map;
  }, [current, nextSummary, nextMonth]);

  const weekEnds = useMemo(() => {
    const map: Record<string, WeekEndTotals | undefined> = {};
    for (const end of monthWeeks(month).map(weekEndDate)) {
      const b = balances[end];
      map[end] = b && { bank: bankBalance(b, accounts), credit: creditPosition(b, accounts), utilization: creditUtilization(b, accounts) };
    }
    return map;
  }, [balances, month, accounts]);

  function go(next: string) {
    setSelected(null);
    setSelectedWeekEnd(null);
    // The current month is the default, so it needs no parameter
    setMonthParam(next === thisMonth ? null : next);
  }

  const totals = current?.totals;
  const money = (cents: number | undefined) => (cents == null ? "—" : formatCurrency(cents));
  const count = current?.days?.reduce((n, d) => n + d.transactions.length, 0);

  return (
    <div className="space-y-6">
      <PageHeader title="Calendar" description="Each month's transactions, past and upcoming, day by day" />

      <OverviewSection id="calendar">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label="Income"
            value={money(totals?.income)}
            sub={count == null ? " " : `${count} ${count === 1 ? "transaction" : "transactions"} this month`}
          />
          <StatTile label="Expenses" value={money(totals?.expenses)} sub="Purchases and bills" />
          <StatTile label="Loan payments" value={money(totals?.loanPayments)} sub="Transfers into loans" />
          <StatTile label="Net" value={money(totals?.net)} sub="Income less expenses" />
        </div>
      </OverviewSection>

      {/* Fills the screen below the nav bar (3.5rem and its border, the banner, the 1rem gap above the
          controls and the page's 1.5rem padding), so the center button can always reach the top */}
      <div className="min-h-[calc(100lvh-6rem-1px-var(--banner-h))] space-y-6">
        <div ref={controls} className="relative flex scroll-mt-[calc(1rem+var(--banner-h))] flex-wrap items-center justify-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => controls.current?.scrollIntoView({ block: "start" })}
            aria-label="Center calendar"
            title="Center calendar"
          >
            <AlignVerticalJustifyStart className="h-4 w-4" />
          </Button>
          <Button variant="outline" size="icon" onClick={() => go(shiftMonth(month, -1))} aria-label="Previous month">
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <h2 className="min-w-44 text-center text-xl font-bold tracking-tight tabular-nums sm:min-w-56 sm:text-3xl" aria-live="polite">
            {format(monthDate, "MMMM yyyy")}
          </h2>
          <Button variant="outline" size="icon" onClick={() => go(shiftMonth(month, 1))} aria-label="Next month">
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button variant="outline" onClick={() => go(thisMonth)} disabled={month === thisMonth}>
            Today
          </Button>
          {/* Out of the flow so the controls stay centered while a month loads */}
          {isLoading && <span className="absolute right-0 text-xs text-muted-foreground">Loading…</span>}
        </div>

        {isError && !current && (
          <p className="flex items-center gap-2 text-sm text-destructive">
            <CircleAlert className="h-4 w-4" /> Could not load this month&apos;s transactions.
          </p>
        )}

        <MonthGrid month={month} days={days} weekEnds={weekEnds} today={today} onSelect={setSelected} onSelectWeekEnd={setSelectedWeekEnd} />

        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <Legend className="bg-green-500" label="Income" />
          <Legend className="bg-red-500" label="Expense" />
          <Legend className="bg-blue-500" label="Transfer" />
          <span className="inline-flex items-center gap-1.5">
          <TriangleAlert className="h-3 w-3 text-amber-600 dark:text-amber-400" />
          A payment is reduced, or stopped (red), because money or credit runs short
        </span>
        <span>Upcoming transactions are dimmed.</span>
          <span>Week end shows Bank / Cash and Credit at the end of each Saturday: credit is the balance owed, or the available credit, in green, when nothing is owed. Owed credit turns red at 25% of the limit. Select a week end to see every account&apos;s balance.</span>
        </p>
      </div>

      <DaySheet
        date={selected}
        day={selected ? days[selected] : undefined}
        accounts={accounts}
        categories={categories}
        today={today}
        onClose={() => setSelected(null)}
      />

      <WeekEndSheet
        date={selectedWeekEnd}
        balances={selectedWeekEnd ? balances[selectedWeekEnd] : undefined}
        accounts={accounts}
        today={today}
        onClose={() => setSelectedWeekEnd(null)}
      />
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${className}`} />
      {label}
    </span>
  );
}
