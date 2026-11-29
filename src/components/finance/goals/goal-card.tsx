import { format } from "date-fns";
import { CheckCircle2, Pencil, PiggyBank, TrendingDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatCurrency, parseDate } from "@/lib/finance/formatters";
import { cn } from "@/lib/utils";
import type { GoalWithStatus } from "@/types/finance/goal";

/** Years the server looks ahead for a goal's date (GOAL_HORIZON_YEARS in the goals handler) */
const HORIZON_YEARS = 10;

const day = (date: string) => format(parseDate(date), "d MMM yyyy");

/** "12 days", "about 6 weeks", "about 3 months": how late, in the largest unit that reads naturally */
export function lateness(days: number): string {
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"}`;
  if (days < 60) return `about ${Math.round(days / 7)} weeks`;
  if (days < 365 * 2) return `about ${Math.round(days / 30.4)} months`;
  return `about ${Math.round(days / 365)} years`;
}

/** The lines that say where a goal stands: the figures, when it is reached, and how it sits against its date */
export function goalWording(goal: GoalWithStatus): { figures: string; when: string; deadline: string | null; late: boolean } {
  const { status } = goal;
  const save = goal.kind === "save";
  const late = status.onTrack === false;

  const figures = save
    ? `${formatCurrency(status.currentCents)} of ${formatCurrency(goal.targetCents)}`
    : status.reached
      ? `Paid off, from ${formatCurrency(goal.startCents)}`
      : `${formatCurrency(Math.max(0, status.currentCents))} still owed, from ${formatCurrency(goal.startCents)}`;

  const when = status.reached
    ? "Reached"
    : status.reachedOn
      ? `Reached on ${day(status.reachedOn)}`
      : `Not reached within ${HORIZON_YEARS} years at your current schedule`;

  let deadline: string | null = null;
  if (goal.targetDate && !status.reached) {
    if (status.onTrack) deadline = `On track for ${day(goal.targetDate)}`;
    else if (status.lateDays != null) deadline = `${lateness(status.lateDays)} after your ${day(goal.targetDate)} target`;
    else deadline = `Will miss your ${day(goal.targetDate)} target`;
  }
  return { figures, when, deadline, late };
}

/** One goal: where it stands, and when it is reached */
export function GoalCard({ goal, onEdit }: { goal: GoalWithStatus; onEdit: () => void }) {
  const { status } = goal;
  const save = goal.kind === "save";
  const Icon = status.reached ? CheckCircle2 : save ? PiggyBank : TrendingDown;
  const { figures, when, deadline, late } = goalWording(goal);

  return (
    <Card className="gap-0 py-4">
      <CardContent className="space-y-3 px-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className={cn("mt-0.5 rounded-full bg-muted p-2", status.reached && "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-500")}>
              <Icon className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h3 className="truncate font-semibold">{goal.name}</h3>
              <p className="truncate text-xs text-muted-foreground">
                {goal.accountName || "Account removed"} · {save ? "Savings goal" : "Payoff goal"}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={onEdit} aria-label={`Edit ${goal.name}`}>
            <Pencil className="h-4 w-4" />
          </Button>
        </div>

        <div>
          <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
            <span className="font-mono tabular-nums">{figures}</span>
            <span className="font-mono tabular-nums text-muted-foreground">{Math.floor(status.progress * 100)}%</span>
          </div>
          <div
            className="h-2 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(status.progress * 100)}
            aria-label={`${goal.name} progress`}
          >
            <div
              className={cn("h-full rounded-full", status.reached ? "bg-emerald-500" : "bg-primary")}
              style={{ width: `${status.progress * 100}%` }}
            />
          </div>
        </div>

        <div className="space-y-0.5 text-sm">
          <p className={cn(status.reached && "font-medium text-emerald-600 dark:text-emerald-500", !status.reached && !status.reachedOn && "text-muted-foreground")}>
            {when}
          </p>
          {deadline && (
            <p className={cn("text-xs", late ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>{deadline}</p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
