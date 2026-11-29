import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/finance/formatters";
import type { BudgetRow as Row } from "@/lib/finance/budget";
import { cn } from "@/lib/utils";

/** One budgeted category: spent (solid) and expected (lighter) against its target */
export function BudgetRow({ row, color, onEdit }: { row: Row; color: string; onEdit: () => void }) {
  const over = row.spent > row.target;
  const willBeOver = !over && row.spent + row.expected > row.target;
  // The bar is the target's width; anything past it is cut off and told by colour and text
  const pct = (cents: number) => `${Math.min(100, Math.max(0, (cents / row.target) * 100))}%`;
  // The bar is neutral until there is something to say; the dot carries the category colour
  const fill = over ? "var(--color-red-500)" : willBeOver ? "var(--color-amber-500)" : "var(--primary)";

  return (
    <li className="space-y-1.5 px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-sm font-medium capitalize">
          <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          <span className="truncate">{row.category}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-sm tabular-nums">
          <span className="font-mono">
            {formatCurrency(row.spent)} <span className="text-muted-foreground">of {formatCurrency(row.target)}</span>
          </span>
          <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onEdit} aria-label={`Change the ${row.category} target`}>
            <Pencil className="h-3.5 w-3.5" />
          </Button>
        </span>
      </div>
      <div
        className="relative h-2 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${formatCurrency(row.spent)} spent and ${formatCurrency(row.expected)} expected of ${formatCurrency(row.target)}`}
      >
        <div className="absolute inset-y-0 left-0 opacity-40" style={{ width: pct(row.spent + row.expected), backgroundColor: fill }} />
        <div className="absolute inset-y-0 left-0" style={{ width: pct(row.spent), backgroundColor: fill }} />
      </div>
      <div className="flex justify-between gap-3 text-xs text-muted-foreground">
        <span>{row.expected > 0 ? `${formatCurrency(row.expected)} still expected` : " "}</span>
        <span className={cn("font-mono tabular-nums", over && "text-red-600 dark:text-red-400", willBeOver && "text-amber-600 dark:text-amber-400")}>
          {row.left >= 0 ? `${formatCurrency(row.left)} left` : `${formatCurrency(-row.left)} over`}
        </span>
      </div>
    </li>
  );
}
