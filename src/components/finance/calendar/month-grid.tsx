"use client";

import { TriangleAlert } from "lucide-react";
import { formatCurrency } from "@/lib/finance/formatters";
import { monthWeeks, shortfall, weekEndDate } from "@/lib/finance/calendar";
import { cn } from "@/lib/utils";
import type { DaySummary } from "@/types/finance/summary";
import type { ProjectedTransaction } from "@/types/finance/projection";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
/** Transactions listed in a day cell before "+N more" */
const MAX_LINES = 3;

export const TX_TEXT: Record<ProjectedTransaction["type"], string> = {
  credit: "text-green-600 dark:text-green-500",
  debit: "text-red-600 dark:text-loss",
  transfer: "text-blue-600 dark:text-blue-400",
};

const TX_DOT: Record<ProjectedTransaction["type"], string> = {
  credit: "bg-green-500",
  debit: "bg-red-500",
  transfer: "bg-blue-500",
};

/** A payment that cannot be made as planned: red when stopped, amber when reduced */
export const SHORT_TEXT = { stopped: "text-red-600 dark:text-loss", reduced: "text-amber-600 dark:text-amber-400" } as const;

/** "+$2,100.00", "-$60.00"; a transfer has no sign */
export function amountLabel(tx: Pick<ProjectedTransaction, "type" | "amount">): string {
  const sign = tx.type === "credit" ? "+" : tx.type === "debit" ? "-" : "";
  return `${sign}${formatCurrency(tx.amount)}`;
}

/** At the end of a day (cents): bank / cash total, and credit as owed (negative) or available (see creditPosition) */
export interface WeekEndTotals {
  bank: number;
  credit: number;
  /** Owed share of the credit limit, 0 to 1 or more; null when unknown (see creditUtilization) */
  utilization: number | null;
}

/** "$15K" for the narrow layout */
const compact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 0,
});

/** Seven day columns and the week-end column. Inline so the layout never depends on a cached stylesheet */
/** Owed credit is shown in red from this share of the limit; below it, in blue */
const HIGH_UTILIZATION = 0.25;

// The week-end column is only as wide as its widest figure; the days share the rest
const COLUMNS = { gridTemplateColumns: "repeat(7, minmax(0, 1fr)) max-content" };

interface MonthGridProps {
  /** yyyy-MM */
  month: string;
  /** The month's days keyed by yyyy-MM-dd; empty while loading */
  days: Record<string, DaySummary>;
  /** Totals at the end of each row's Saturday, keyed by that Saturday (which may be in the next month) */
  weekEnds: Record<string, WeekEndTotals | undefined>;
  /** yyyy-MM-dd */
  today: string;
  onSelect: (date: string) => void;
  /** Called with a row's Saturday (yyyy-MM-dd) when its week-end cell is chosen */
  onSelectWeekEnd: (date: string) => void;
}

/** One month as a Sunday-to-Saturday grid of days with their transactions, and each week's closing totals */
export function MonthGrid({ month, days, weekEnds, today, onSelect, onSelectWeekEnd }: MonthGridProps) {
  const weeks = monthWeeks(month);

  return (
    <div className="overflow-hidden rounded-lg border border-background bg-card">
      {/* One grid for the heading row and the weeks, so the week-end column has one width */}
      <div className="grid" style={COLUMNS}>
        {WEEKDAYS.map((d, i) => (
          <div
            key={d}
            className={cn(
              "border-b bg-muted/40 py-2 text-center text-xs font-medium text-muted-foreground",
              i === WEEKDAYS.length - 1 && "border-r"
            )}
          >
            {d}
          </div>
        ))}
        <div className="border-b bg-background px-2 py-2 text-left text-xs font-medium text-muted-foreground sm:px-4">
          <span className="sm:hidden">End</span>
          <span className="hidden sm:inline">Week end</span>
        </div>
        {weeks.map((week, w) => {
          const bottom = w === weeks.length - 1 ? "border-b-0" : "border-b";
          const end = weekEndDate(week);
          const totals = weekEnds[end];
          return [
            ...week.map((date, i) => {
              const edge = cn("border-r", bottom);
              if (!date) return <div key={`blank-${w}-${i}`} className={cn("min-h-16 bg-muted/20 sm:min-h-28", edge)} />;

              const txs = days[date]?.transactions ?? [];
              const short = txs.map(shortfall).filter((s) => s != null);
              const upcoming = date > today;
              const isToday = date === today;
              const dayNumber = Number(date.slice(8));

              return (
                <button
                  key={date}
                  type="button"
                  onClick={() => onSelect(date)}
                  aria-label={`${date}, ${txs.length} ${txs.length === 1 ? "transaction" : "transactions"}${short.length ? `, ${short.length} reduced or stopped` : ""}`}
                  className={cn(
                    "flex min-h-16 min-w-0 flex-col gap-1 p-1 text-left transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none sm:min-h-28 sm:p-1.5",
                    edge,
                    isToday && "bg-primary/5 ring-1 ring-inset ring-primary/40"
                  )}
                >
                  <span
                    className={cn(
                      "flex items-center gap-1 text-xs tabular-nums",
                      isToday ? "font-semibold text-primary" : "text-muted-foreground"
                    )}
                  >
                    {dayNumber}
                    {/* Also covers payments hidden under "+N more", and narrow screens */}
                    {short.length > 0 && (
                      <TriangleAlert className={cn("h-3 w-3", SHORT_TEXT[short.includes("stopped") ? "stopped" : "reduced"])} aria-hidden />
                    )}
                  </span>

                  {/* Narrow screens: one dot per transaction */}
                  <span className={cn("flex flex-wrap gap-0.5 sm:hidden", upcoming && "opacity-50")}>
                    {txs.slice(0, 8).map((t, j) => (
                      <span key={j} className={cn("h-1.5 w-1.5 rounded-full", TX_DOT[t.type])} />
                    ))}
                  </span>

                  {/* Wider screens: description and amount */}
                  <span className={cn("hidden min-w-0 flex-col gap-0.5 sm:flex", upcoming && "opacity-60")}>
                    {txs.slice(0, MAX_LINES).map((t, j) => {
                      const s = shortfall(t);
                      return (
                        <span key={j} className="flex min-w-0 items-baseline justify-between gap-1 text-[11px] leading-tight">
                          <span className="truncate">{t.description}</span>
                          <span className={cn("shrink-0 font-mono tabular-nums", s ? SHORT_TEXT[s] : TX_TEXT[t.type])}>
                            {s === "stopped" ? "Stopped" : amountLabel(t)}
                          </span>
                        </span>
                      );
                    })}
                    {txs.length > MAX_LINES && (
                      <span className="text-[11px] leading-tight text-muted-foreground">+{txs.length - MAX_LINES} more</span>
                    )}
                  </span>
                </button>
              );
            }),
            <WeekEndCell
              key={`end-${end}`}
              end={end}
              totals={totals}
              upcoming={end > today}
              className={bottom}
              onSelect={onSelectWeekEnd}
            />,
          ];
        })}
      </div>
    </div>
  );
}

/** Green for available credit (nothing owed); owed credit is blue, or red from 25% of the limit or when the limit is unknown */
function creditTone({ credit, utilization }: WeekEndTotals): string {
  if (credit >= 0) return TX_TEXT.credit;
  return utilization == null || utilization >= HIGH_UTILIZATION ? TX_TEXT.debit : TX_TEXT.transfer;
}

/**
 * Closing totals for one week: cash (bank and cash accounts), and credit owed (negative) or available.
 * Choosing it opens every account's balance at that week end
 */
function WeekEndCell({
  end,
  totals,
  upcoming,
  className,
  onSelect,
}: {
  /** The row's Saturday, yyyy-MM-dd */
  end: string;
  totals: WeekEndTotals | undefined;
  upcoming: boolean;
  className?: string;
  onSelect: (date: string) => void;
}) {
  const rows = [
    { label: "Cash", cents: totals?.bank, tone: totals && totals.bank < 0 ? TX_TEXT.debit : TX_TEXT.credit },
    { label: "Credit", cents: totals?.credit, tone: totals && creditTone(totals) },
  ];
  return (
    <button
      type="button"
      onClick={() => onSelect(end)}
      aria-label={`Week ending ${end}, all account balances`}
      className={cn(
        "flex min-h-16 flex-col justify-center bg-background px-2 py-1 text-left transition-colors hover:bg-accent/50 focus-visible:bg-accent/50 focus-visible:outline-none sm:min-h-28 sm:px-4",
        className
      )}
      title={upcoming ? "Projected totals at the end of this Saturday" : "Totals at the end of this Saturday"}
    >
      <dl className={cn("flex flex-col gap-1 whitespace-nowrap", upcoming && "opacity-70")}>
        {rows.map((r) => (
          <div key={r.label} className="leading-tight">
            <dt className="text-[10px] text-muted-foreground">{r.label}</dt>
            <dd className={cn("font-mono text-[11px] font-medium tabular-nums sm:text-xs", r.cents != null && r.tone)}>
              {r.cents == null ? (
                "—"
              ) : (
                <>
                  <span className="sm:hidden">{compact.format(r.cents / 100)}</span>
                  <span className="hidden sm:inline">{formatCurrency(r.cents)}</span>
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </button>
  );
}
