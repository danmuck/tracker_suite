// Undoing an applied transaction's effect on account balances: shared by the transaction routes and
// by an account delete that reverses the transactions it removes.
// Pure: no framework, browser or server imports (browser-reachable).

import type { Collection } from "@/lib/data/store";
import { isDebtType, shapeAccount, type AccountDoc, type TransactionDoc } from "./docs";

/** `Account.findById` as a hydrated document: shaped, or null. */
export async function findAccount(acc: Collection<AccountDoc>, id: string): Promise<AccountDoc | null> {
  const raw = await acc.findById(id);
  return raw ? shapeAccount(raw) : null;
}

/** A balance change to one account. */
export interface BalanceChange {
  accountId: string;
  delta: number;
}

/**
 * The changes that undo an applied transfer, given each end's account type: the opposite signs of
 * the apply paths.
 */
export function transferReversal(
  transfer: { accountId: string; toAccountId: string; amount: number },
  sourceType: string | undefined,
  destType: string | undefined,
): BalanceChange[] {
  if (transfer.amount <= 0) return [];
  return [
    { accountId: transfer.accountId, delta: isDebtType(sourceType) ? -transfer.amount : transfer.amount },
    { accountId: transfer.toAccountId, delta: isDebtType(destType) ? transfer.amount : -transfer.amount },
  ];
}

/**
 * The balance changes that undo an applied transaction (PUT and DELETE share them): the opposite
 * signs of the apply paths. Reads only; `applyChanges` writes them.
 */
export async function reversalOf(acc: Collection<AccountDoc>, existing: TransactionDoc): Promise<BalanceChange[]> {
  if (existing.type === "transfer" && existing.toAccountId) {
    if (existing.amount <= 0) return [];
    const oldSource = await findAccount(acc, existing.accountId); // T10 / T21
    const oldDest = await findAccount(acc, existing.toAccountId); // T11 / T22
    return transferReversal({ ...existing, toAccountId: existing.toAccountId }, oldSource?.type, oldDest?.type);
  }
  const oldAcct = await findAccount(acc, existing.accountId); // T13 / T24
  const oldIsDebt = isDebtType(oldAcct?.type);
  let reversal: number;
  if (oldIsDebt) {
    reversal = existing.type === "credit" ? existing.amount : -existing.amount;
  } else {
    reversal = existing.type === "credit" ? -existing.amount : existing.amount;
  }
  return [{ accountId: existing.accountId, delta: reversal }];
}

/** Writes balance changes: one change as a single update, several as one batch (T12 / T23, T14 / T25). */
export async function applyChanges(acc: Collection<AccountDoc>, changes: BalanceChange[]): Promise<void> {
  if (changes.length === 1) {
    await acc.updateById(changes[0].accountId, { $inc: { balance: changes[0].delta } });
  } else if (changes.length > 1) {
    await acc.batchUpdate(changes.map((c) => ({ filter: { _id: c.accountId }, update: { $inc: { balance: c.delta } } })));
  }
}
