"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSWRConfig } from "swr";
import { format } from "date-fns";
import { ChevronLeft, ChevronRight, CircleAlert, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatTile } from "@/components/stat-tile";
import { OverviewSection } from "@/components/finance/overview-section";
import { LimitDialog } from "@/components/finance/budget/limit-dialog";
import { LimitRow } from "@/components/finance/budget/limit-row";
import { useCategories } from "@/hooks/finance/use-categories";
import { useSummary } from "@/hooks/finance/use-summary";
import { useTakeHome } from "@/hooks/finance/use-take-home";
import { useWeeklyLimits } from "@/hooks/finance/use-weekly-limits";
import { useQueryParam } from "@/hooks/use-query-param";
import { localTodayStr } from "@/lib/finance/dates";
import { formatCurrency, parseDate } from "@/lib/finance/formatters";
import { OVERALL_SCOPE, parseWeek, shiftDay, weekBudget } from "@/lib/finance/weekly-budget";
import { cn } from "@/lib/utils";
import type { WeeklyLimit } from "@/types/finance/weekly-limit";

// Categories that are not purchases: a limit on them would never fill
const NOT_SPENDING = new Set(["transfer"]);
const FALLBACK_COLOR = "#94a3b8";
/** Earlier weeks shown under the current one */
const HISTORY_WEEKS = 6;

/** What the limit dialog is open for: the overall limit, a category's, or a new category limit */
type Editing = { scope?: string } | null;

/** "Nov 15 – 21, 2026", or with both months when the week crosses one */
function weekTitle(weekStart: string): string {
  const start = parseDate(weekStart);
  const end = parseDate(shiftDay(weekStart, 6));
  const sameMonth = start.getMonth() === end.getMonth();
  return `${format(start, "MMM d")} – ${format(end, sameMonth ? "d, yyyy" : "MMM d, yyyy")}`;
}

/** One week's figures: the week's summary against the limits. Undefined until that week has loaded */
function useWeek(weekStart: string, limits: WeeklyLimit[], today: string, weeklyNet: number | null) {
  const date = useMemo(() => parseDate(weekStart), [weekStart]);
  const { summary, isLoading, isError } = useSummary("weekly", date);
  // Only this week's answer: while another week loads, show no figures instead of the last week's
  const current = summary?.period.start.slice(0, 10) === weekStart ? summary : undefined;
  const figures = useMemo(
    () => (current?.days ? weekBudget(limits, current.days, weekStart, today, weeklyNet) : undefined),
    [current, limits, weekStart, today, weeklyNet]
  );
  return { figures, isLoading, failed: isError && !current };
}

/** Budget's Weekly section: limits on one-off spending, week by week */
export function WeeklySection() {
  const today = localTodayStr();
  const thisWeek = parseWeek(null, today);
  const [weekParam, setWeekParam] = useQueryParam("week");
  const weekStart = parseWeek(weekParam, today);
  const [editing, setEditing] = useState<Editing>(null);
  const { mutate } = useSWRConfig();

  const { limits, isLoading: limitsLoading, isError: limitsError } = useWeeklyLimits();
  const { categories } = useCategories();
  const { weeklyNet } = useTakeHome();
  const net = weeklyNet(weekStart);
  const { figures, isLoading, failed } = useWeek(weekStart, limits, today, net);

  const colors = useMemo(() => new Map(categories.map((c) => [c.name.toLowerCase(), c.color])), [categories]);
  const limited = new Set(limits.map((l) => l.scope));
  const choices = categories.map((c) => c.name).filter((name) => !limited.has(name) && !NOT_SPENDING.has(name)).sort();
  const stepsOf = (scope: string | undefined) => limits.find((l) => l.scope === scope)?.steps ?? [];

  function go(next: string) {
    // The current week is the default, so it needs no parameter
    setWeekParam(next === thisWeek ? null : next);
  }

  const money = (cents: number | null | undefined) => (cents == null ? "—" : formatCurrency(cents));
  const overall = figures?.overall;
  const hasOverall = !!overall && (overall.limit != null || overall.needsPay);
  const past = weekStart < thisWeek;
  const upcoming = weekStart > thisWeek;

  return (
    <div className="space-y-6">
      <OverviewSection id="budget-weekly">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile
            label="Weekly limit"
            value={money(overall?.limit)}
            sub={
              !hasOverall
                ? "No overall limit this week"
                : overall?.percent != null
                  ? `${+(overall.percent * 100).toFixed(2)}% of ${net == null ? "take-home pay" : `${formatCurrency(net)} take-home`}`
                  : "For one-off spending"
            }
          />
          <StatTile label="Spent" value={money(overall?.spent)} sub={past ? "One-off purchases that week" : "One-off purchases so far"} />
          <StatTile label="Expected" value={money(overall?.expected)} sub="Dated later this week" />
          <StatTile
            label={overall?.left != null && overall.left < 0 ? "Over" : "Left"}
            value={money(overall?.left == null ? null : Math.abs(overall.left))}
            sub={hasOverall ? "Limit less spent and expected" : "Set a limit to see this"}
          />
        </div>
      </OverviewSection>

      <div className="relative flex flex-wrap items-center justify-center gap-2">
        <Button variant="outline" size="icon" onClick={() => go(shiftDay(weekStart, -7))} aria-label="Previous week">
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <h2 className="min-w-64 text-center text-2xl font-bold tracking-tight tabular-nums sm:text-3xl" aria-live="polite">
          {weekTitle(weekStart)}
        </h2>
        <Button variant="outline" size="icon" onClick={() => go(shiftDay(weekStart, 7))} aria-label="Next week">
          <ChevronRight className="h-4 w-4" />
        </Button>
        <Button variant="outline" onClick={() => go(thisWeek)} disabled={weekStart === thisWeek}>
          This week
        </Button>
        {/* Out of the flow so the controls stay centered while a week loads */}
        {(isLoading || limitsLoading) && <span className="absolute right-0 text-xs text-muted-foreground">Loading…</span>}
      </div>

      {(failed || limitsError) && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <CircleAlert className="h-4 w-4" /> Could not load this week&apos;s budget.
        </p>
      )}

      {figures && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">Overall</h2>
            {!hasOverall && (
              <Button size="sm" onClick={() => setEditing({ scope: OVERALL_SCOPE })}>
                <Plus className="h-4 w-4" /> Set a weekly limit
              </Button>
            )}
          </div>
          <Card className="gap-0 py-0">
            {hasOverall ? (
              <ul>
                <LimitRow row={figures.overall} label="All one-off spending" large onEdit={() => setEditing({ scope: OVERALL_SCOPE })} />
              </ul>
            ) : (
              <p className="px-4 py-4 text-sm text-muted-foreground">
                {upcoming ? "Nothing is planned" : `${formatCurrency(figures.overall.spent)} of one-off spending`} this week, with no
                limit set. A limit can be a dollar amount or a share of your take-home pay, and can rise over time.
              </p>
            )}
          </Card>
          <p className="text-xs text-muted-foreground">
            Recurring bills are not counted here.
            {figures.recurring.spent + figures.recurring.expected > 0 &&
              ` This week has ${formatCurrency(figures.recurring.spent)} of them paid${
                figures.recurring.expected > 0 ? ` and ${formatCurrency(figures.recurring.expected)} to come` : ""
              }.`}{" "}
            <Link href="/finance/budget?view=recurring" className="underline underline-offset-2 hover:text-foreground">
              Plan them in Recurring
            </Link>
            .
          </p>
        </section>
      )}

      {figures && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-semibold">By category</h2>
            <Button size="sm" variant="outline" onClick={() => setEditing({})} disabled={choices.length === 0}>
              <Plus className="h-4 w-4" /> Add category limit
            </Button>
          </div>
          {figures.rows.length > 0 ? (
            <Card className="gap-0 py-0">
              <ul className="divide-y">
                {figures.rows.map((row) => (
                  <LimitRow
                    key={row.scope}
                    row={row}
                    label={row.scope}
                    color={colors.get(row.scope) ?? FALLBACK_COLOR}
                    onEdit={() => setEditing({ scope: row.scope })}
                  />
                ))}
              </ul>
            </Card>
          ) : (
            <p className="text-sm text-muted-foreground">No category has a weekly limit this week.</p>
          )}
          {figures.overlaps && (
            <p className="text-xs text-muted-foreground">
              A purchase with more than one category counts in full under each, so the rows can add up to more than Spent.
            </p>
          )}
        </section>
      )}

      {figures && figures.unlimited.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-semibold">Without a category limit</h2>
          <Card className="gap-0 py-0">
            <ul className="divide-y">
              {figures.unlimited.map((row) => (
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
                    {/* Only a real category without a limit of its own can get one here */}
                    {choices.includes(row.tag) && (
                      <Button variant="outline" size="sm" onClick={() => setEditing({ scope: row.tag })}>
                        Set a limit
                      </Button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-semibold">Earlier weeks</h2>
        <Card className="gap-0 py-0">
          <ul className="divide-y">
            {Array.from({ length: HISTORY_WEEKS }, (_, i) => shiftDay(weekStart, -7 * (i + 1))).map((start) => (
              <HistoryRow key={start} weekStart={start} limits={limits} today={today} weeklyNet={weeklyNet(start)} onOpen={() => go(start)} />
            ))}
          </ul>
        </Card>
      </section>

      {editing && (
        <LimitDialog
          scope={editing.scope}
          choices={choices}
          steps={stepsOf(editing.scope)}
          weekStart={weekStart}
          weeklyNet={net}
          onClose={() => setEditing(null)}
          onSaved={() => void mutate(() => true)}
        />
      )}
    </div>
  );
}

/** One earlier week as a line: its one-off spending against the overall limit it had */
function HistoryRow({
  weekStart,
  limits,
  today,
  weeklyNet,
  onOpen,
}: {
  weekStart: string;
  limits: WeeklyLimit[];
  today: string;
  weeklyNet: number | null;
  onOpen: () => void;
}) {
  const { figures } = useWeek(weekStart, limits, today, weeklyNet);
  const row = figures?.overall;
  const limit = row?.limit ?? null;
  const used = row ? row.spent + row.expected : 0;
  const over = limit != null && used > limit;
  const width = limit ? `${Math.min(100, (used / limit) * 100)}%` : "0%";

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="grid w-full grid-cols-[7.5rem_1fr_auto] items-center gap-3 px-4 py-2.5 text-left text-sm transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none"
      >
        <span className="text-muted-foreground">{weekTitle(weekStart).replace(/, \d{4}$/, "")}</span>
        <span className="relative h-2 overflow-hidden rounded-full bg-muted" aria-hidden>
          <span className="absolute inset-y-0 left-0" style={{ width, backgroundColor: over ? "var(--color-red-500)" : "var(--primary)" }} />
        </span>
        <span className={cn("font-mono tabular-nums", over && "text-red-600 dark:text-red-400")}>
          {row ? formatCurrency(used) : "…"}
          <span className="text-muted-foreground"> of {limit != null ? formatCurrency(limit) : "—"}</span>
        </span>
      </button>
    </li>
  );
}
