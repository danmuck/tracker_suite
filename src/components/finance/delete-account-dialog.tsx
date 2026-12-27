"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog";
import { TYPE_STYLE } from "@/components/finance/transaction-styles";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { deleteAccount, useAccountDeletePreview } from "@/hooks/finance/use-accounts";
import { formatCurrency, formatDate } from "@/lib/finance/formatters";
import { cadenceLabel } from "@/lib/finance/recurring-plan";
import { cn } from "@/lib/utils";
import type { Account, AccountDeletePreview, DeleteBalances } from "@/types/finance/account";
import type { Transaction } from "@/types/finance/transaction";

interface DeleteAccountDialogProps {
  /** The account to delete; the dialog is open while it is set. Key the dialog by its id. */
  account: Account | null;
  accounts: Account[];
  onClose: () => void;
  onDeleted: () => Promise<unknown>;
}

/** Confirms an account delete: names what goes with it and asks what happens to other balances. */
export function DeleteAccountDialog({ account, accounts, onClose, onDeleted }: DeleteAccountDialogProps) {
  const [balances, setBalances] = useState<DeleteBalances>("keep");
  const { preview, isValidating, isError, mutate } = useAccountDeletePreview(account?._id ?? null);

  async function handleDelete() {
    if (!account) return;
    try {
      // The choice is only offered when it makes a difference
      await deleteAccount(account._id, preview?.balanceChanges.length ? balances : "keep");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete account");
      return;
    }
    toast.success("Account deleted");
    await onDeleted();
  }

  return (
    <DeleteConfirmDialog
      open={!!account}
      onOpenChange={(o) => !o && onClose()}
      onConfirm={handleDelete}
      title="Delete account"
      description={`Are you sure you want to delete "${account?.name}"? All of its transactions are deleted too. This cannot be undone.`}
      confirmDisabled={!preview || isValidating || isError}
    >
      {isError ? (
        <div className="flex items-center justify-between gap-3 text-sm">
          <p className="text-destructive">Could not load this account&apos;s transactions.</p>
          <Button variant="outline" size="sm" onClick={() => mutate()} disabled={isValidating}>
            Retry
          </Button>
        </div>
      ) : account && preview ? (
        <PreviewDetails
          account={account}
          accounts={accounts}
          preview={preview}
          balances={balances}
          onBalancesChange={setBalances}
        />
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Checking its transactions
        </p>
      )}
    </DeleteConfirmDialog>
  );
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

function PreviewDetails({
  account,
  accounts,
  preview,
  balances,
  onBalancesChange,
}: {
  account: Account;
  accounts: Account[];
  preview: AccountDeletePreview;
  balances: DeleteBalances;
  onBalancesChange: (balances: DeleteBalances) => void;
}) {
  const { active, pastCount, balanceChanges, recurringKept } = preview;

  /** When it happens and, for a transfer, the account on the other side */
  function detail(t: Transaction) {
    const when = t.isRecurring && t.recurrenceRule ? cadenceLabel(t.recurrenceRule) : formatDate(t.date);
    if (t.type !== "transfer") return when;
    const outgoing = t.accountId === account._id;
    const other = accounts.find((a) => a._id === (outgoing ? t.toAccountId : t.accountId));
    return other ? `${when}, ${outgoing ? "to" : "from"} ${other.name}` : when;
  }

  return (
    <div className="min-w-0 space-y-4 text-sm">
      {active.length > 0 ? (
        <div className="space-y-2">
          <p className="font-medium">{count(active.length, "active transaction")} will be deleted</p>
          <ul className="max-h-48 divide-y overflow-y-auto rounded-md border" tabIndex={0} aria-label="Active transactions">
            {active.map((t) => (
              <li key={t._id} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate">{t.description}</p>
                  <p className="truncate text-xs text-muted-foreground">{detail(t)}</p>
                </div>
                <Badge variant="outline" className={cn("capitalize", TYPE_STYLE[t.type].badge)}>
                  {t.type}
                </Badge>
                <span className="tabular-nums">{formatCurrency(t.amount, account.currency)}</span>
              </li>
            ))}
          </ul>
          {pastCount > 0 && <p className="text-muted-foreground">and {count(pastCount, "past transaction")}</p>}
        </div>
      ) : (
        <p className="text-muted-foreground">
          {pastCount > 0
            ? `No active transactions. ${count(pastCount, "past transaction")} will be deleted.`
            : "This account has no transactions."}
        </p>
      )}

      {balanceChanges.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="mb-2 font-medium">Balances of your other accounts</legend>
          <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-checked:border-primary">
            <input
              type="radio"
              name="delete-balances"
              className="mt-0.5 accent-primary"
              checked={balances === "keep"}
              onChange={() => onBalancesChange("keep")}
            />
            <span>
              Keep them as they are
              <span className="block text-xs text-muted-foreground">
                Money already moved by transfers stays where it is.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-3 rounded-md border p-3 has-checked:border-primary">
            <input
              type="radio"
              name="delete-balances"
              className="mt-0.5 accent-primary"
              checked={balances === "reverse"}
              onChange={() => onBalancesChange("reverse")}
            />
            <span className="min-w-0">
              Reverse the transfers
              <span className="block text-xs text-muted-foreground">
                Undoes past one-time transfers with this account.
              </span>
              {balanceChanges.map((c) => (
                <span key={c.accountId} className="mt-1 block text-xs tabular-nums">
                  {c.name}: {formatCurrency(c.before, c.currency)} → {formatCurrency(c.after, c.currency)}
                </span>
              ))}
            </span>
          </label>
        </fieldset>
      )}

      {recurringKept && (
        <p className="text-xs text-muted-foreground">
          Past payments of recurring transfers can&apos;t be reversed. They stay in the other account&apos;s balance.
        </p>
      )}
    </div>
  );
}
