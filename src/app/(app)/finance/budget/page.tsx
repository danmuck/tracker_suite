"use client";

import { Suspense, useMemo, useState } from "react";
import { useSWRConfig } from "swr";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight, CircleAlert, PiggyBank, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { PageHeader } from "@/components/page-header";
import { StatTile } from "@/components/stat-tile";
import { BudgetRow } from "@/components/finance/budget/budget-row";
import { TargetDialog } from "@/components/finance/budget/target-dialog";
import { useBudgets } from "@/hooks/finance/use-budgets";
import { useCategories } from "@/hooks/finance/use-categories";
import { useSummary } from "@/hooks/finance/use-summary";
import { useQueryParam } from "@/hooks/use-query-param";
import { budgetMonth } from "@/lib/finance/budget";
import { parseMonth, shiftMonth } from "@/lib/finance/calendar";
import { localTodayStr } from "@/lib/finance/dates";
import { formatCurrency, parseDate } from "@/lib/finance/formatters";
import { OverviewSection } from "@/components/finance/overview-section";

export default function FinanceBudgetPage() {
  return (
    <Suspense fallback={<LoadingState variant="cards" />}>
      <BudgetContent />
    </Suspense>
  );
}

// Categories that are not purchases: a target on them would never fill
const NOT_SPENDING = new Set(["transfer"]);
const FALLBACK_COLOR = "#94a3b8";

/** What the target dialog is open for: a new budget (optionally for a named category), or a change */
type Editing = { category?: string; current?: number } | null;

function BudgetContent() {
  const today = localTodayStr();
  const thisMonth = today.slice(0, 7);
  const [monthParam, setMonthParam] = useQueryParam("month");
  const month = parseMonth(monthParam, today);
  const [editing, setEditing] = useState<Editing>(null);
  const { mutate } = useSWRConfig();

  const monthDate = useMemo(() => parseDate(`${month}-01`), [month]);
  const monthLabel = format(monthDate, "MMMM yyyy");
  const { summary, isLoading, isError } = useSummary("monthly", monthDate);
  const { budgets, isLoading: budgetsLoading, isError: budgetsError } = useBudgets();
  const { categories } = useCategories();

  // Only this month's answer: while another month loads, show no figures instead of the last month's
  const current = summary?.period.start.slice(0, 7) === month ? summary : undefined;
  const figures = useMemo(
    () => (current?.days ? budgetMonth(budgets, current.days.map((d) => ({ ...d, date: d.date.slice(0, 10) })), month, today) : undefined),
    [budgets, current, month, today]
  );

  const colors = useMemo(() => new Map(categories.map((c) => [c.name.toLowerCase(), c.color])), [categories]);
  const budgeted = new Set(figures?.rows.map((r) => r.category));
  const choices = categories.map((c) => c.name).filter((name) => !budgeted.has(name) && !NOT_SPENDING.has(name)).sort();

  function go(next: string) {
    // The current month is the default, so it needs no parameter
    setMonthParam(next === thisMonth ? null : next);
  }

  const money = (cents: number | undefined) => (cents == null ? "—" : formatCurrency(cents));
  const totals = figures?.totals;
  const loading = isLoading || budgetsLoading;
  const failed = (isError && !current) || budgetsError;
  const empty = figures && figures.rows.length === 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Budget" description="A monthly spending target for each category, against what you spent" />

      <OverviewSection id="budget">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Budgeted" value={money(totals?.budgeted)} sub={`Targets for ${format(monthDate, "MMMM")}`} />
          <StatTile label="Spent" value={money(totals?.spent)} sub="In budgeted categories" />
          <StatTile label="Expected" value={money(totals?.expected)} sub="Scheduled, still to come" />
          <StatTile
            label={totals && totals.left < 0 ? "Over" : "Left"}
            value={money(totals && Math.abs(totals.left))}
            sub="Budgeted less spent and expected"
          />
        </div>
      </OverviewSection>

      <div className="relative flex flex-wrap items-center justify-center gap-2">
        <Button variant="outline" size="icon" onClick={() => go(shiftMonth(month, -1))} aria-label="Previous month">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <h2 className="min-w-56 text-center text-2xl font-bold tracking-tight tabular-nums sm:text-3xl" aria-live="polite">
          {monthLabel}
        </h2>
        <Button variant="outline" size="icon" onClick={() => go(shiftMonth(month, 1))} aria-label="Next month">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button variant="outline" onClick={() => go(thisMonth)} disabled={month === thisMonth}>
          Today
        </Button>
        {/* Out of the flow so the controls stay centered while a month loads */}
        {loading && <span className="absolute right-0 text-xs text-muted-foreground">Loading…</span>}
      </div>

      {failed && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <CircleAlert className="h-4 w-4" /> Could not load this month&apos;s budget.
        </p>
      )}

      {empty ? (
        <EmptyState
          icon={PiggyBank}
          title={`No budgets for ${monthLabel}`}
          description="Set a monthly target for a category to see how your spending compares."
          action={choices.length > 0 ? { label: "Add budget", onClick: () => setEditing({}) } : undefined}
        />
      ) : (
        figures && (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">Budgets</h2>
              <Button size="sm" onClick={() => setEditing({})} disabled={choices.length === 0}>
                <Plus className="h-4 w-4" /> Add budget
              </Button>
            </div>
            <Card className="gap-0 py-0">
              <ul className="divide-y">
                {figures.rows.map((row) => (
                  <BudgetRow
                    key={row.category}
                    row={row}
                    color={colors.get(row.category) ?? FALLBACK_COLOR}
                    onEdit={() => setEditing({ category: row.category, current: row.target })}
                  />
                ))}
              </ul>
            </Card>
            {figures.overlaps && (
              <p className="text-xs text-muted-foreground">
                A purchase with more than one category counts in full under each, so the rows can add up to more than Spent.
              </p>
            )}
          </section>
        )
      )}

      {figures && figures.unbudgeted.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-semibold">Not budgeted</h2>
            <span className="font-mono text-sm tabular-nums text-muted-foreground">
              {formatCurrency(figures.unbudgetedTotal.spent)} spent
              {figures.unbudgetedTotal.expected > 0 && `, ${formatCurrency(figures.unbudgetedTotal.expected)} expected`}
            </span>
          </div>
          <Card className="gap-0 py-0">
            <ul className="divide-y">
              {figures.unbudgeted.map((row) => (
                <li key={row.tag} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="flex min-w-0 items-center gap-2 capitalize">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: colors.get(row.tag) ?? FALLBACK_COLOR }} />
                    <span className="truncate">{row.tag}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-3">
                    <span className="font-mono tabular-nums">
                      {formatCurrency(row.spent)}
                      {row.expected > 0 && <span className="text-muted-foreground"> + {formatCurrency(row.expected)}</span>}
                    </span>
                    {/* Only a real category can have a target */}
                    {choices.includes(row.tag) && (
                      <Button variant="outline" size="sm" onClick={() => setEditing({ category: row.tag })}>
                        Set a target
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      {editing && (
        <TargetDialog
          choices={choices}
          category={editing.category}
          current={editing.current}
          month={month}
          monthLabel={monthLabel}
          onClose={() => setEditing(null)}
          onSaved={() => void mutate(() => true)}
        />
      )}
    </div>
  );
}
