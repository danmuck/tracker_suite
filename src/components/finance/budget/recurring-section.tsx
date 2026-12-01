"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSWRConfig } from "swr";
import { ArrowRight, CircleAlert, Pencil, Plus, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog";
import { EmptyState } from "@/components/empty-state";
import { StatTile } from "@/components/stat-tile";
import { OverviewSection } from "@/components/finance/overview-section";
import { ScheduleEditor } from "@/components/finance/schedule-editor";
import { TransactionForm } from "@/components/finance/transaction-form";
import { useAccounts } from "@/hooks/finance/use-accounts";
import { useFinanceProfile } from "@/hooks/finance/use-finance-profile";
import {
  createTransaction,
  deleteTransaction,
  setAmountSchedule,
  updateTransaction,
  useTransactions,
} from "@/hooks/finance/use-transactions";
import { localTodayStr } from "@/lib/finance/dates";
import { centsToDollars, formatCurrency, formatDate } from "@/lib/finance/formatters";
import { cadenceLabel, recurringPlan, type PlanChange, type PlanRow } from "@/lib/finance/recurring-plan";
import { cn } from "@/lib/utils";
import type { Transaction, TransactionFormData, TransactionType } from "@/types/finance/transaction";

const GROUPS: { key: "income" | "bills" | "transfers"; title: string; type: TransactionType; empty: string; add: string }[] = [
  { key: "income", title: "Income", type: "credit", empty: "No recurring income.", add: "Add income" },
  { key: "bills", title: "Bills and subscriptions", type: "debit", empty: "No recurring bills.", add: "Add a bill" },
  { key: "transfers", title: "Transfers and payments", type: "transfer", empty: "No recurring transfers.", add: "Add a transfer" },
];

/** Budget's Recurring section: every recurring transaction in one place, with its amounts over time */
export function RecurringSection() {
  const today = localTodayStr();
  const { mutate } = useSWRConfig();
  const { transactions, isLoading, isError } = useTransactions({ isRecurring: true, limit: 200 });
  // Archived accounts too, so an old series still shows its account name
  const { accounts } = useAccounts(undefined, { includeArchived: true });
  const { profile } = useFinanceProfile();

  const [adding, setAdding] = useState<TransactionType | null>(null);
  const [editTarget, setEditTarget] = useState<Transaction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  /** The transaction whose amount changes are being written */
  const [savingId, setSavingId] = useState<string | null>(null);

  const names = useMemo(() => Object.fromEntries(accounts.map((a) => [a._id, a.name])), [accounts]);
  const plan = useMemo(
    () =>
      recurringPlan(transactions, today, {
        datasheet: [profile?.salaryTransactionId, profile?.rentTransactionId].filter((id): id is string => !!id),
        paymentPlan: accounts.map((a) => a.paymentTransactionId).filter((id): id is string => !!id),
      }),
    [transactions, today, profile, accounts]
  );

  // Balances, summaries and projections all follow a recurring transaction
  const refresh = () => mutate(() => true);

  async function handleCreate(data: TransactionFormData) {
    try {
      await createTransaction(data);
      await refresh();
      setAdding(null);
      toast.success("Recurring transaction added");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create transaction");
      throw err;
    }
  }

  async function handleEdit(data: TransactionFormData) {
    if (!editTarget) return;
    try {
      await updateTransaction(editTarget._id, data);
      await refresh();
      setEditTarget(null);
      toast.success("Recurring transaction updated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update transaction");
      throw err;
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await deleteTransaction(deleteTarget._id);
      await refresh();
      setDeleteTarget(null);
      toast.success("Recurring transaction deleted");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete transaction");
    }
  }

  /** Writes a series' whole list of dated amounts */
  async function writeChanges(row: PlanRow, changes: PlanChange[], done: string) {
    setSavingId(row.tx._id);
    try {
      await setAmountSchedule(row.tx._id, changes.map((c) => ({ effectiveDate: c.effectiveDate, amount: centsToDollars(c.amount) })));
      await refresh();
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update the amount");
    } finally {
      setSavingId(null);
    }
  }

  const { totals } = plan;
  const perMonth = (cents: number) => `${formatCurrency(cents)} a month`;
  const empty = !isLoading && transactions.length === 0;

  return (
    <div className="space-y-6">
      <OverviewSection id="budget-recurring">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatTile label="Income per week" value={formatCurrency(totals.income.perWeek)} sub={perMonth(totals.income.perMonth)} />
          <StatTile label="Bills per week" value={formatCurrency(totals.bills.perWeek)} sub={perMonth(totals.bills.perMonth)} />
          <StatTile label="Transfers per week" value={formatCurrency(totals.transfers.perWeek)} sub={perMonth(totals.transfers.perMonth)} />
          <StatTile
            label={totals.left.perWeek < 0 ? "Short per week" : "Left per week"}
            value={formatCurrency(Math.abs(totals.left.perWeek))}
            sub={`${perMonth(Math.abs(totals.left.perMonth))} after recurring`}
          />
        </div>
      </OverviewSection>

      <p className="text-sm text-muted-foreground">
        Every recurring transaction, spread over a week and a month at today&apos;s amounts. Add a dated change to plan an amount that
        rises or falls later; projections and the calendar follow it. Income here is what reaches your account.
      </p>

      {isError && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <CircleAlert className="h-4 w-4" /> Could not load the recurring transactions.
        </p>
      )}

      {empty ? (
        <EmptyState
          icon={Repeat}
          title="No recurring transactions"
          description="Add your pay, rent, bills and subscriptions to plan them in one place."
          action={{ label: "Add a bill", onClick: () => setAdding("debit") }}
        />
      ) : (
        GROUPS.map((group) => (
          <section key={group.key} className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">{group.title}</h2>
              <Button size="sm" variant="outline" onClick={() => setAdding(group.type)}>
                <Plus className="h-4 w-4" /> {group.add}
              </Button>
            </div>
            {plan[group.key].length === 0 ? (
              <p className="text-sm text-muted-foreground">{group.empty}</p>
            ) : (
              <Card className="gap-0 py-0">
                <ul className="divide-y">
                  {plan[group.key].map((row) => (
                    <PlanItem
                      key={row.tx._id}
                      row={row}
                      names={names}
                      saving={savingId === row.tx._id}
                      onEdit={() => setEditTarget(row.tx)}
                      onDelete={() => setDeleteTarget(row.tx)}
                      onAddChange={(date, cents) =>
                        writeChanges(row, [...row.changes.filter((c) => c.effectiveDate !== date), { effectiveDate: date, amount: cents }], "Change added")
                      }
                      onRemoveChange={(date) => writeChanges(row, row.changes.filter((c) => c.effectiveDate !== date), "Change removed")}
                    />
                  ))}
                </ul>
              </Card>
            )}
          </section>
        ))
      )}

      <Dialog open={adding != null} onOpenChange={(open) => !open && setAdding(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add a recurring transaction</DialogTitle>
          </DialogHeader>
          {adding && (
            <TransactionForm
              key={adding}
              defaultValues={{ type: adding, isRecurring: true, date: today }}
              onSubmit={handleCreate}
              onCancel={() => setAdding(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit recurring transaction</DialogTitle>
            <DialogDescription>Changes apply to every occurrence.</DialogDescription>
          </DialogHeader>
          {editTarget && (
            <TransactionForm
              key={editTarget._id}
              defaultValues={{
                description: editTarget.description,
                amount: editTarget.amount / 100,
                date: editTarget.date,
                accountId: editTarget.accountId,
                toAccountId: editTarget.toAccountId,
                type: editTarget.type,
                categoryTags: editTarget.categoryTags,
                isRecurring: editTarget.isRecurring,
                recurrenceRule: editTarget.recurrenceRule,
                notes: editTarget.notes,
                amountSchedule: editTarget.amountSchedule,
              }}
              onSubmit={handleEdit}
              onCancel={() => setEditTarget(null)}
            />
          )}
        </DialogContent>
      </Dialog>

      <DeleteConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={handleDelete}
        title="Delete recurring transaction"
        description={`Delete "${deleteTarget?.description}"? Every occurrence is removed, past and upcoming. This cannot be undone. To stop it from a date instead, edit it and set an end date.`}
      />
    </div>
  );
}

const MANAGED: Record<"datasheet" | "payment-plan", { badge: string; note: string }> = {
  datasheet: { badge: "Datasheet", note: "Its amounts come from the Datasheet." },
  "payment-plan": { badge: "Payment plan", note: "Its amounts come from the account's payment plan on the Datasheet." },
};

/** One recurring transaction: what it is, what it comes to, and its amounts over time */
function PlanItem({
  row,
  names,
  saving,
  onEdit,
  onDelete,
  onAddChange,
  onRemoveChange,
}: {
  row: PlanRow;
  names: Record<string, string>;
  saving: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onAddChange: (date: string, cents: number) => void;
  onRemoveChange: (date: string) => void;
}) {
  const { tx } = row;
  const rule = tx.recurrenceRule!;
  const managed = row.managedBy ? MANAGED[row.managedBy] : null;
  const [first, ...later] = row.changes;
  const dimmed = row.state !== "active";

  return (
    <li className={cn("space-y-2 px-4 py-3", dimmed && "opacity-70")}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 space-y-0.5">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <span className="truncate">{tx.description}</span>
            {managed && (
              <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
                {managed.badge}
              </Badge>
            )}
            {row.state === "upcoming" && (
              <Badge variant="outline" className="h-5 px-1.5 text-[11px]">
                Starts {formatDate(first.effectiveDate)}
              </Badge>
            )}
            {row.state === "ended" && (
              <Badge variant="outline" className="h-5 px-1.5 text-[11px]">
                Ended {rule.endDate ? formatDate(rule.endDate) : ""}
              </Badge>
            )}
          </p>
          <p className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <span>{cadenceLabel(rule)}</span>
            <span aria-hidden>·</span>
            <span>{names[tx.accountId] ?? "Unknown account"}</span>
            {tx.type === "transfer" && tx.toAccountId && (
              <>
                <ArrowRight className="h-3 w-3" />
                <span>{names[tx.toAccountId] ?? "Unknown account"}</span>
              </>
            )}
            {tx.categoryTags.length > 0 && (
              <>
                <span aria-hidden>·</span>
                <span className="capitalize">{tx.categoryTags.join(", ")}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3">
          <dl className="grid grid-cols-3 gap-x-4 text-right text-xs text-muted-foreground">
            <div>
              <dt>Each time</dt>
              <dd className="font-mono text-sm font-medium tabular-nums text-foreground">{formatCurrency(row.amount)}</dd>
            </div>
            <div>
              <dt>Per week</dt>
              <dd className="font-mono text-sm tabular-nums text-foreground">{formatCurrency(row.perWeek)}</dd>
            </div>
            <div>
              <dt>Per month</dt>
              <dd className="font-mono text-sm tabular-nums text-foreground">{formatCurrency(row.perMonth)}</dd>
            </div>
          </dl>
          <div className="flex gap-1">
            <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Edit ${tx.description}`} onClick={onEdit}>
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 hover:text-destructive" aria-label={`Delete ${tx.description}`} onClick={onDelete}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-muted-foreground">Amount over time:</span>
        {managed ? (
          <>
            <span className="text-muted-foreground">
              {row.next ? `${formatCurrency(row.next.amount)} from ${formatDate(row.next.effectiveDate)}. ` : ""}
              {managed.note}
            </span>
            <Link href="/finance/datasheet" className="underline underline-offset-2 hover:text-foreground">
              Open the Datasheet
            </Link>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-0.5 text-sm">
              <span className="text-muted-foreground">From the start</span>
              <span className="font-medium tabular-nums">{formatCurrency(first.amount)}</span>
            </span>
            <ScheduleEditor
              entries={later.map((c) => ({ effectiveDate: c.effectiveDate, value: c.amount }))}
              valueMode="money"
              onAdd={onAddChange}
              onRemove={onRemoveChange}
              disabled={saving}
              emptyLabel="no changes planned"
            />
          </>
        )}
      </div>
    </li>
  );
}
