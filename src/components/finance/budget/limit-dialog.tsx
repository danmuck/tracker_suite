"use client";

import { useState } from "react";
import { format } from "date-fns";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { saveWeeklyLimit } from "@/hooks/finance/use-weekly-limits";
import { dollarsToCents, formatCurrency, parseDate } from "@/lib/finance/formatters";
import { OVERALL_SCOPE, hasAnyLimit, isDay, normalizeSteps, weekStartOf } from "@/lib/finance/weekly-budget";
import type { WeeklyLimitStep } from "@/types/finance/weekly-limit";

export interface LimitDialogProps {
  /** The limit being changed: OVERALL_SCOPE or a category. Undefined to add one for a category */
  scope?: string;
  /** Categories to pick from when adding; ignored when `scope` is given */
  choices: string[];
  /** The limit's changes so far */
  steps: WeeklyLimitStep[];
  /** yyyy-MM-dd: the week being viewed, offered as the start of a new change */
  weekStart: string;
  /** This week's take-home pay in cents, to show what a percent comes to; null when unknown */
  weeklyNet: number | null;
  onClose: () => void;
  /** Called after a successful write */
  onSaved: () => void;
}

type Kind = "amount" | "percent" | "none";

const MAX_DOLLARS = 1_000_000;
const weekLabel = (from: string) => format(parseDate(from), "MMM d, yyyy");

/** What a change says, for the list: "$150.00 a week", "15% of take-home pay", "No limit" */
function stepLabel(step: WeeklyLimitStep, weeklyNet: number | null): string {
  if (step.cents != null) return `${formatCurrency(step.cents)} a week`;
  if (step.percent == null) return "No limit";
  const share = `${+(step.percent * 100).toFixed(2)}% of take-home pay`;
  return weeklyNet == null ? share : `${share} (${formatCurrency(Math.round(step.percent * weeklyNet))} at today's pay)`;
}

/**
 * One weekly limit as a list of dated changes, like the Datasheet's changes over time: add
 * "from this week the limit is…", remove a change, or remove the limit. Saved as a whole.
 */
export function LimitDialog({ scope, choices, steps: saved, weekStart, weeklyNet, onClose, onSaved }: LimitDialogProps) {
  const [picked, setPicked] = useState(scope ?? choices[0] ?? "");
  const [steps, setSteps] = useState<WeeklyLimitStep[]>(() => normalizeSteps(saved));
  const [from, setFrom] = useState(weekStart);
  const [kind, setKind] = useState<Kind>("amount");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  const overall = picked === OVERALL_SCOPE;
  const number = Number(value);
  const valueOk =
    kind === "none" ||
    (value.trim() !== "" &&
      Number.isFinite(number) &&
      (kind === "amount" ? number >= 0.01 && number <= MAX_DOLLARS : number > 0 && number <= 100));
  const pending = isDay(from) && valueOk;
  // Something typed that is not yet in the list
  const typed = kind === "none" ? false : value.trim() !== "";

  /** The change the form describes, when it is complete */
  function draft(): WeeklyLimitStep | null {
    if (!pending) return null;
    return {
      from: weekStartOf(from),
      cents: kind === "amount" ? dollarsToCents(number) : null,
      percent: kind === "percent" ? number / 100 : null,
    };
  }

  function add() {
    const step = draft();
    if (!step) return;
    setSteps(normalizeSteps([...steps, step]));
    setValue("");
  }

  async function write(next: WeeklyLimitStep[], done: string) {
    setBusy(true);
    try {
      await saveWeeklyLimit(picked, next);
      toast.success(done);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update the limit");
    } finally {
      setBusy(false);
    }
  }

  function save() {
    // A change that was typed but not added is part of what the person means to save
    const step = typed ? draft() : null;
    const next = step ? normalizeSteps([...steps, step]) : steps;
    void write(next, hasAnyLimit(next) ? "Limit saved" : "Limit removed");
  }

  const title = scope === undefined ? "Add a category limit" : overall ? "Overall weekly limit" : `${picked} weekly limit`;
  const canSave = picked !== "" && !busy && (typed ? pending : true) && (steps.length > 0 || typed);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) save();
          }}
        >
          <DialogHeader>
            <DialogTitle className={scope !== undefined && !overall ? "capitalize" : undefined}>{title}</DialogTitle>
            <DialogDescription>
              {overall
                ? "For all one-off spending in a week. Recurring bills are not counted."
                : "For one-off spending in this category in a week. Recurring bills are not counted."}{" "}
              Each change applies from its week on; earlier weeks keep the limit they had.
            </DialogDescription>
          </DialogHeader>

          {scope === undefined && (
            <div className="space-y-2">
              <Label htmlFor="limit-category">Category</Label>
              <Select value={picked} onValueChange={setPicked}>
                <SelectTrigger id="limit-category" className="w-full capitalize">
                  <SelectValue placeholder="Pick a category" />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((name) => (
                    <SelectItem key={name} value={name} className="capitalize">
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-sm font-medium">Changes over time</p>
            {steps.length === 0 ? (
              <p className="text-sm text-muted-foreground">None yet. Add the first one below.</p>
            ) : (
              <ul className="divide-y rounded-lg border text-sm">
                {steps.map((step) => (
                  <li key={step.from} className="flex items-center justify-between gap-3 px-3 py-2">
                    <span className="min-w-0">
                      <span className="text-muted-foreground">From {weekLabel(step.from)}: </span>
                      <span className="font-medium tabular-nums">{stepLabel(step, weeklyNet)}</span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove the change from ${weekLabel(step.from)}`}
                      className="shrink-0 text-muted-foreground hover:text-destructive"
                      onClick={() => setSteps(steps.filter((s) => s.from !== step.from))}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <fieldset className="space-y-3 rounded-lg border p-3">
            <legend className="px-1 text-sm font-medium">Add a change</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="limit-from">From the week of</Label>
                <Input id="limit-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="limit-kind">The limit is</Label>
                <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
                  <SelectTrigger id="limit-kind" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="amount">A dollar amount</SelectItem>
                    <SelectItem value="percent">A percent of take-home pay</SelectItem>
                    <SelectItem value="none">No limit from then on</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {kind !== "none" && (
              <div className="space-y-1.5">
                <Label htmlFor="limit-value">{kind === "amount" ? "Amount per week ($)" : "Percent of weekly take-home pay (%)"}</Label>
                <Input
                  id="limit-value"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  max={kind === "amount" ? MAX_DOLLARS : 100}
                  step="0.01"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  autoFocus
                />
                {kind === "percent" && (
                  <p className="text-xs text-muted-foreground">
                    {weeklyNet == null
                      ? "The Datasheet has no salary yet, so a percent limit shows no amount until it does."
                      : `Take-home pay is ${formatCurrency(weeklyNet)} a week now${
                          valueOk && value.trim() !== "" ? `, so this is ${formatCurrency(Math.round((number / 100) * weeklyNet))}` : ""
                        }. It follows every raise on the Datasheet.`}
                  </p>
                )}
              </div>
            )}
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                {isDay(from) ? `Starts Sunday, ${weekLabel(weekStartOf(from))}.` : "Pick a date."}
              </p>
              <Button type="button" variant="outline" size="sm" disabled={!pending} onClick={add}>
                <Plus className="h-4 w-4" /> Add change
              </Button>
            </div>
          </fieldset>

          <DialogFooter className="gap-2 sm:justify-between">
            {saved.length > 0 ? (
              <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void write([], "Limit removed")}>
                Remove this limit
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!canSave}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
