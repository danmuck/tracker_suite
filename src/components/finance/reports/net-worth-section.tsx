"use client";

import { useState } from "react";
import { format } from "date-fns";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { LineChart as LineChartIcon } from "lucide-react";
import { ChartCard } from "@/components/chart-card";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { StatTile } from "@/components/stat-tile";
import { ChartContainer, ChartTooltip, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useNetWorth } from "@/hooks/finance/use-net-worth";
import { formatCurrency, parseDate } from "@/lib/finance/formatters";
import type { NetWorthPoint, NetWorthRange } from "@/types/finance/net-worth";
import { axisDollars, dayLabel } from "./format";
import { OverviewSection } from "@/components/finance/overview-section";

const RANGES: { value: NetWorthRange; label: string }[] = [
  { value: "30d", label: "30 days" },
  { value: "1y", label: "1 year" },
  { value: "all", label: "All" },
];

const SERIES = [
  { key: "assets", label: "Assets", color: "var(--chart-2)" },
  { key: "liabilities", label: "Debts", color: "var(--chart-1)" },
  { key: "netWorth", label: "Net worth", color: "var(--foreground)" },
] as const;

const config: ChartConfig = Object.fromEntries(SERIES.map((s) => [s.key, { label: s.label, color: s.color }]));

type Row = { date: string; point: NetWorthPoint; [series: string]: number | string | NetWorthPoint | undefined };

/** Recorded values under the series' own keys, estimated ones under `<key>Est`; the first recorded point carries both so the dashed line meets the solid one */
function chartRows(points: NetWorthPoint[]): Row[] {
  const firstRecorded = points.findIndex((p) => !p.estimated);
  return points.map((point, i) => {
    const row: Row = { date: point.date, point };
    for (const { key } of SERIES) {
      if (!point.estimated) row[key] = point[key];
      if (point.estimated || (i === firstRecorded && i > 0)) row[`${key}Est`] = point[key];
    }
    return row;
  });
}

function PointTooltip({ active, payload }: { active?: boolean; payload?: { payload: Row }[] }) {
  const point = active ? payload?.[0]?.payload.point : undefined;
  if (!point) return null;
  return (
    <div className="rounded-lg border bg-background px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium">
        {dayLabel(point.date)}
        {point.estimated && <span className="ml-1.5 font-normal text-muted-foreground">estimated</span>}
      </p>
      {SERIES.map((s) => (
        <p key={s.key} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
            {s.label}
          </span>
          <span className="font-mono tabular-nums">{formatCurrency(point[s.key])}</span>
        </p>
      ))}
    </div>
  );
}

/** Assets, debts and net worth over time; the part before balances were recorded is dashed */
export function NetWorthSection() {
  const [range, setRange] = useState<NetWorthRange>("30d");
  const { netWorth, isLoading, isError } = useNetWorth(range);

  const points = netWorth?.points ?? [];
  const first = points[0];
  const last = points.at(-1);
  const hasEstimate = points.some((p) => p.estimated);
  const tick = (date: string) => format(parseDate(date), range === "30d" ? "d MMM" : "MMM yy");
  const change = first && last ? last.netWorth - first.netWorth : 0;

  const accounts = (netWorth?.accounts ?? []).filter((a) => first?.balances[a._id] != null || last?.balances[a._id] != null);
  const balance = (point: NetWorthPoint | undefined, id: string) => (point?.balances[id] == null ? "—" : formatCurrency(point.balances[id]));

  return (
    <div className="space-y-6">
      <Tabs value={range} onValueChange={(v) => setRange(v as NetWorthRange)}>
        <TabsList>
          {RANGES.map((r) => (
            <TabsTrigger key={r.value} value={r.value}>{r.label}</TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {isLoading && !netWorth ? (
        <LoadingState variant="chart" />
      ) : isError && !netWorth ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Could not load net worth. Try again.</p>
      ) : !last ? (
        <EmptyState icon={LineChartIcon} title="No accounts yet" description="Add an account to start tracking net worth." />
      ) : (
        <>
          <OverviewSection id="reports.net-worth">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatTile label="Net worth" value={formatCurrency(last.netWorth)} sub={`As of ${dayLabel(last.date)}`} />
              <StatTile
                label="Change"
                value={points.length < 2 ? "—" : `${change > 0 ? "+" : ""}${formatCurrency(change)}`}
                sub={points.length < 2 ? "Needs more history" : `Since ${dayLabel(first.date)}${first.estimated ? " (estimated)" : ""}`}
              />
              <StatTile label="Assets" value={formatCurrency(last.assets)} sub="Bank and cash" />
              <StatTile label="Debts" value={formatCurrency(last.liabilities)} sub="Cards and loans" />
            </div>
          </OverviewSection>

          <ChartCard
            title="Net worth over time"
            description={
              hasEstimate && netWorth?.firstRecorded
                ? `Estimated before ${dayLabel(netWorth.firstRecorded)} (dashed): rebuilt from your transactions. Recorded from then on.`
                : "Recorded each day you use Finance."
            }
          >
            {points.length < 2 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                History builds from today: balances are recorded each day you use Finance.
              </p>
            ) : (
              <>
                <ChartContainer config={config} className="h-[300px] w-full">
                  <LineChart data={chartRows(points)} margin={{ left: 4, right: 12, top: 8 }}>
                    <CartesianGrid vertical={false} strokeDasharray="3 3" />
                    <XAxis dataKey="date" tickFormatter={tick} tick={{ fontSize: 11 }} minTickGap={28} />
                    <YAxis tickFormatter={axisDollars} tick={{ fontSize: 11 }} width={52} />
                    <ChartTooltip content={<PointTooltip />} />
                    {SERIES.map((s) => (
                      <Line key={`${s.key}Est`} dataKey={`${s.key}Est`} stroke={s.color} strokeWidth={s.key === "netWorth" ? 2.5 : 1.5} strokeDasharray="5 4" strokeOpacity={0.7} dot={false} activeDot={false} isAnimationActive={false} />
                    ))}
                    {SERIES.map((s) => (
                      <Line key={s.key} dataKey={s.key} stroke={s.color} strokeWidth={s.key === "netWorth" ? 2.5 : 1.5} dot={points.length <= 12} isAnimationActive={false} />
                    ))}
                  </LineChart>
                </ChartContainer>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {SERIES.map((s) => (
                    <span key={s.key} className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                      {s.label}
                    </span>
                  ))}
                  {hasEstimate && (
                    <span className="flex items-center gap-1.5">
                      <span className="w-5 border-t-2 border-dashed border-muted-foreground" />
                      Estimated
                    </span>
                  )}
                </div>
              </>
            )}
          </ChartCard>

          {accounts.length > 0 && (
            <ChartCard title="Accounts" description={points.length < 2 ? "Balances today." : `Balances on ${dayLabel(first.date)} and ${dayLabel(last.date)}. Cards and loans show what is owed.`}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    {points.length >= 2 && <TableHead className="text-right">Start{first.estimated ? " (est.)" : ""}</TableHead>}
                    <TableHead className="text-right">Now</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {accounts.map((a) => (
                    <TableRow key={a._id}>
                      <TableCell>
                        {a.name}
                        {a.isArchived && <span className="ml-1.5 text-xs text-muted-foreground">archived</span>}
                      </TableCell>
                      {points.length >= 2 && <TableCell className="text-right font-mono tabular-nums">{balance(first, a._id)}</TableCell>}
                      <TableCell className="text-right font-mono tabular-nums">{balance(last, a._id)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ChartCard>
          )}
        </>
      )}
    </div>
  );
}
