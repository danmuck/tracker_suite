import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/finance/formatters";
import type { WeekRow } from "@/lib/finance/weekly-budget";
import { cn } from "@/lib/utils";

/**
 * One weekly limit: spent (solid) and expected (lighter) against it. `color` gives a category
 * its dot; the overall row has none. A percent limit with no pay to apply it to shows no bar.
 */
export function LimitRow({
  row,
  label,
  color,
  large,
  onEdit,
}: {
  row: WeekRow;
  label: string;
  color?: string;
  /** The overall limit: a taller bar and bigger figures */
  large?: boolean;
  onEdit: () => void;
}) {
  const limit = row.limit;
  const over = limit != null && row.spent > limit;
  const willBeOver = limit != null && !over && row.spent + row.expected > limit;
  // The bar is the limit's width; anything past it is cut off and told by colour and text
  const pct = (cents: number) => (limit ? `${Math.min(100, Math.max(0, (cents / limit) * 100))}%` : "0%");
  const fill = over ? "var(--color-red-500)" : willBeOver ? "var(--color-amber-500)" : "var(--primary)";
  const share = row.percent != null ? `${+(row.percent * 100).toFixed(2)}% of take-home` : null;

  return (
    <li className={cn("space-y-1.5 px-4", large ? "py-4" : "py-3")}>
      <div className="flex items-baseline justify-between gap-3">
        <span // A category name is stored in lowercase; the overall label is already a sentence
        className={cn("flex min-w-0 items-center gap-2 font-medium", color && "capitalize", large ? "text-base" : "text-sm")}>
          {color && <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />}
          <span className="truncate">{label}</span>
        </span>
        <span className={cn("flex shrink-0 items-center gap-1 tabular-nums", large ? "text-base" : "text-sm")}>
          <span className="font-mono">
            {formatCurrency(row.spent)}{" "}
            <span className="text-muted-foreground">of {limit != null ? formatCurrency(limit) : "—"}</span>
          </span>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onEdit} aria-label={`Change the ${label} limit`}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        </span>
      </div>
      <div
        className={cn("relative overflow-hidden rounded-full bg-muted", large ? "h-3" : "h-2")}
        role="img"
        aria-label={
          limit != null
            ? `${formatCurrency(row.spent)} spent and ${formatCurrency(row.expected)} expected of ${formatCurrency(limit)}`
            : `${formatCurrency(row.spent)} spent; the limit has no amount yet`
        }
      >
        <div className="absolute inset-y-0 left-0 opacity-40" style={{ width: pct(row.spent + row.expected), backgroundColor: fill }} />
        <div className="absolute inset-y-0 left-0" style={{ width: pct(row.spent), backgroundColor: fill }} />
      </div>
      <div className="flex justify-between gap-3 text-xs text-muted-foreground">
        <span>
          {[share, row.expected > 0 ? `${formatCurrency(row.expected)} still expected` : null].filter(Boolean).join(" · ") || " "}
        </span>
        {row.needsPay ? (
          <span>Needs a salary on the Datasheet</span>
        ) : (
          row.left != null && (
            <span className={cn("font-mono tabular-nums", over && "text-red-600 dark:text-red-400", willBeOver && "text-amber-600 dark:text-amber-400")}>
              {row.left >= 0 ? `${formatCurrency(row.left)} left` : `${formatCurrency(-row.left)} over`}
            </span>
          )
        )}
      </div>
    </li>
  );
}
