"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { setBudgetTarget } from "@/hooks/finance/use-budgets";
import { centsToDollars, dollarsToCents } from "@/lib/finance/formatters";

export interface TargetDialogProps {
  /** Categories to pick from when adding; ignored when `category` is given */
  choices: string[];
  /** The category being changed, or undefined to add one */
  category?: string;
  /** Its target this month, in cents, when it has one */
  current?: number;
  /** yyyy-MM the change starts in, and how to say it */
  month: string;
  monthLabel: string;
  onClose: () => void;
  /** Called after a successful write */
  onSaved: () => void;
}

const MAX_DOLLARS = 1_000_000;

/** Set, change or remove one category's monthly target, from the viewed month onward */
export function TargetDialog({ choices, category, current, month, monthLabel, onClose, onSaved }: TargetDialogProps) {
  const [picked, setPicked] = useState(category ?? choices[0] ?? "");
  const [amount, setAmount] = useState(current != null ? String(centsToDollars(current)) : "");
  const [busy, setBusy] = useState(false);

  const dollars = Number(amount);
  const valid = picked !== "" && amount.trim() !== "" && Number.isFinite(dollars) && dollars >= 0.01 && dollars <= MAX_DOLLARS;

  async function write(cents: number | null, done: string) {
    setBusy(true);
    try {
      await setBudgetTarget(picked, month, cents);
      toast.success(done);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update budget");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) void write(dollarsToCents(dollars), "Budget saved");
          }}
        >
          <DialogHeader>
            <DialogTitle className="capitalize">{category ? `${category} budget` : "Add budget"}</DialogTitle>
            <DialogDescription>
              Applies from {monthLabel} onward. Earlier months keep the target they had.
            </DialogDescription>
          </DialogHeader>

          {!category && (
            <div className="space-y-2">
              <Label htmlFor="budget-category">Category</Label>
              <Select value={picked} onValueChange={setPicked}>
                <SelectTrigger id="budget-category" className="w-full capitalize">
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
            <Label htmlFor="budget-amount">Monthly target ($)</Label>
            <Input
              id="budget-amount"
              type="number"
              inputMode="decimal"
              min="0.01"
              max={MAX_DOLLARS}
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              autoFocus
              required
            />
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            {current != null ? (
              <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void write(null, "Budget removed")}>
                Remove from {monthLabel}
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={!valid || busy}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
