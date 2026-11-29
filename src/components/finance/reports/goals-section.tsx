"use client";

import Link from "next/link";
import { format } from "date-fns";
import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import { LoadingState } from "@/components/loading-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { goalWording } from "@/components/finance/goals/goal-card";
import { useGoals } from "@/hooks/finance/use-goals";
import { useNetWorth } from "@/hooks/finance/use-net-worth";
import { formatCurrency, parseDate } from "@/lib/finance/formatters";
import { cn } from "@/lib/utils";
import type { GoalWithStatus } from "@/types/finance/goal";
import type { NetWorthPoint } from "@/types/finance/net-worth";
import { axisDollars, dayLabel } from "./format";

const config: ChartConfig = { balance: { label: "Balance", color: "var(--primary)" } };

type Row = { date: string; balance?: number; balanceEst?: number; estimated: boolean; cents: number };

/** The goal's account balance on each day since the goal was set */
function history(goal: GoalWithStatus, points: NetWorthPoint[]): Row[] {
  const own = points.filter((p) => p.date >= goal.startDate && p.balances[goal.accountId] != null);
  const firstRecorded = own.findIndex((p) => !p.estimated);
  return own.map((p, i) => {
    const cents = p.balances[goal.accountId];
    return {
      date: p.date,
      estimated: p.estimated,
      cents,
      ...(p.estimated ? {} : { balance: cents }),
      ...(p.estimated || (i === firstRecorded && i > 0) ? { balanceEst: cents } : {}),
    };
  });
}

function BalanceTooltip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  const row = active ? payload?.[0]?.payload : undefined;
  if (!row) return null;
  return (
    <div className="rounded-lg border bg-background px-3 py-2 text-xs shadow-md">
      <p className="font-medium">{dayLabel(row.date)}</p>
      <p className="font-mono tabular-nums">
        {formatCurrency(row.cents)}
        {row.estimated && <span className="ml-1.5 font-sans text-muted-foreground">estimated</span>}
      </p>
    </div>
  );
}

function GoalHistory({ goal, points }: { goal: GoalWithStatus; points: NetWorthPoint[] }) {
  const rows = history(goal, points);
  const { figures, when, deadline, late } = goalWording(goal);
  const values = [...rows.map((r) => r.cents), goal.targetCents];
  const pad = Math.max(1, Math.round((Math.max(...values) - Math.min(...values)) * 0.1));

  return (
    <Card className="gap-0 py-4">
      <CardContent className="space-y-3 px-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <div className="min-w-0">
            <h3 className="truncate font-semibold">{goal.name}</h3>
            <p className="truncate text-xs text-muted-foreground">
              {goal.accountName || "Account removed"} · since {dayLabel(goal.startDate)}
            </p>
          </div>
          <span className="font-mono text-sm tabular-nums">{figures}</span>
        </div>

        {rows.length < 2 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">History builds from today: the balance is recorded each day you use Finance.</p>
        ) : (
          <ChartContainer config={config} className="h-[180px] w-full">
            <LineChart data={rows} margin={{ left: 4, right: 12, top: 8 }}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="date" tickFormatter={(d) => format(parseDate(d), "d MMM")} tick={{ fontSize: 11 }} minTickGap={28} />
              <YAxis tickFormatter={axisDollars} tick={{ fontSize: 11 }} width={52} domain={[Math.max(0, Math.min(...values) - pad), Math.max(...values) + pad]} />
              <ChartTooltip content={<BalanceTooltip />} />
              <ReferenceLine y={goal.targetCents} stroke="var(--chart-2)" strokeDasharray="2 3" label={goal.kind === "save" ? { value: "Target", position: "insideTopRight", fontSize: 11, fill: "var(--muted-foreground)" } : undefined} />
              <Line dataKey="balanceEst" stroke="var(--primary)" strokeWidth={2} strokeDasharray="5 4" strokeOpacity={0.7} dot={false} activeDot={false} isAnimationActive={false} />
              <Line dataKey="balance" stroke="var(--primary)" strokeWidth={2} dot={rows.length <= 12} isAnimationActive={false} />
            </LineChart>
          </ChartContainer>
        )}

        <div className="space-y-0.5 text-sm">
          <p className={cn(goal.status.reached && "font-medium text-emerald-600 dark:text-emerald-500", !goal.status.reached && !goal.status.reachedOn && "text-muted-foreground")}>{when}</p>
          {deadline && <p className={cn("text-xs", late ? "text-red-600 dark:text-red-400" : "text-muted-foreground")}>{deadline}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

/** Each goal's account balance since the goal was set, against its target */
export function GoalsSection() {
  const { goals, isLoading, isError } = useGoals();
  // Daily points for a goal set in the last month, monthly for an older one
  const recent = useNetWorth("30d");
  const year = useNetWorth("1y");

  if (isLoading) return <LoadingState variant="cards" />;
  if (isError) return <p className="py-8 text-center text-sm text-muted-foreground">Could not load goals. Try again.</p>;
  if (goals.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-12 text-center">
        <p className="text-sm text-muted-foreground">No goals yet. Set a savings or payoff goal to follow it here.</p>
        <Button asChild variant="outline"><Link href="/finance/goals">Go to Goals</Link></Button>
      </div>
    );
  }

  const daily = recent.netWorth?.points ?? [];
  const monthly = year.netWorth?.points ?? [];
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {goals.map((goal) => (
          <GoalHistory key={goal._id} goal={goal} points={daily.length > 0 && goal.startDate >= daily[0].date ? daily : monthly} />
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Cards and loans show what is owed. Dashed lines are estimated from before balances were recorded.</p>
    </div>
  );
}
