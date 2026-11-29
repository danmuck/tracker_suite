"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createGoal, deleteGoal, updateGoal } from "@/hooks/finance/use-goals";
import { centsToDollars, formatCurrency } from "@/lib/finance/formatters";
import { goalKind } from "@/lib/finance/goals";
import type { Account } from "@/types/finance/account";
import type { GoalWithStatus } from "@/types/finance/goal";

export interface GoalDialogProps {
  /** The goal being edited, or undefined to add one */
  goal?: GoalWithStatus;
  /** Accounts that can take a new goal: active, with none yet */
  accounts: Account[];
  /** yyyy-MM-dd; a target date must be after it */
  today: string;
  onClose: () => void;
  /** Called after a successful write */
  onSaved: () => void;
}

const MAX_DOLLARS = 100_000_000;

/** Add a goal to an account, or change or remove an existing one */
export function GoalDialog({ goal, accounts, today, onClose, onSaved }: GoalDialogProps) {
  const [accountId, setAccountId] = useState(goal?.accountId ?? accounts[0]?._id ?? "");
  const [name, setName] = useState(goal?.name ?? "");
  const [amount, setAmount] = useState(goal?.kind === "save" ? String(centsToDollars(goal.targetCents)) : "");
  const [targetDate, setTargetDate] = useState(goal?.targetDate ?? "");
  const [busy, setBusy] = useState(false);

  const account = accounts.find((a) => a._id === accountId);
  const kind = goal?.kind ?? (account ? goalKind(account.type) : "save");
  const balance = goal ? goal.status.currentCents : (account?.balance ?? 0);
  const dollars = Number(amount);
  const amountOk = kind === "payoff" || (amount.trim() !== "" && Number.isFinite(dollars) && dollars >= 0.01 && dollars <= MAX_DOLLARS);
  // What the server would refuse, said before sending
  const problem =
    !goal && !account ? "Pick an account."
    : kind === "save" && amountOk && Math.round(dollars * 100) <= balance ? `The target must be above the current balance (${formatCurrency(balance)}).`
    : kind === "payoff" && !goal && balance <= 0 ? "Nothing is owed on this account."
    : targetDate !== "" && targetDate <= today ? "The target date must be after today."
    : null;
  const valid = name.trim() !== "" && amountOk && !problem;

  async function run(action: () => Promise<void>, done: string, failed: string) {
    setBusy(true);
    try {
      await action();
      toast.success(done);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : failed);
    } finally {
      setBusy(false);
    }
  }

  function save() {
    const input = {
      name: name.trim(),
      ...(kind === "save" ? { targetDollars: dollars } : {}),
      targetDate: targetDate === "" ? null : targetDate,
    };
    void run(() => (goal ? updateGoal(goal._id, input) : createGoal(accountId, input)), goal ? "Goal saved" : "Goal added", "Failed to save goal");
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) save();
          }}
        >
          <DialogHeader>
            <DialogTitle>{goal ? "Edit goal" : "Add goal"}</DialogTitle>
            <DialogDescription>
              {kind === "save"
                ? "A savings goal is reached when the account's balance meets the target."
                : "A payoff goal is reached when nothing is owed on the account."}
            </DialogDescription>
          </DialogHeader>

          {goal ? (
            <p className="text-sm text-muted-foreground">Account: {goal.accountName || "removed"}</p>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="goal-account">Account</Label>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger id="goal-account" className="w-full">
                  <SelectValue placeholder="Pick an account" />
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a._id} value={a._id}>
                      {a.name} ({formatCurrency(a.balance)}{goalKind(a.type) === "payoff" ? " owed" : ""})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="goal-name">Name</Label>
            <Input id="goal-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={kind === "save" ? "Emergency fund" : "Pay off the card"} required />
          </div>

          {kind === "save" && (
            <div className="space-y-2">
              <Label htmlFor="goal-amount">Target balance ($)</Label>
              <Input id="goal-amount" type="number" inputMode="decimal" min="0.01" max={MAX_DOLLARS} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="goal-date">Target date (optional)</Label>
            <Input id="goal-date" type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </div>

          {problem && <p className="text-sm text-destructive">{problem}</p>}

          <DialogFooter className="gap-2 sm:justify-between">
            {goal ? (
              <Button type="button" variant="ghost" className="text-destructive" disabled={busy} onClick={() => void run(() => deleteGoal(goal._id), "Goal removed", "Failed to remove goal")}>
                Remove goal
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
