// The catch-up step the Finance reads run before they answer: apply transactions whose day has
// arrived, post due recurring items, then post due payment-plan payments. Same order on every route that does it, so a
// charge dated on or before a due date counts toward what is owed whichever route runs first.
// Pure: no framework, browser or server imports (browser-reachable).

import type { Store } from "@/lib/data/store";
import { firstFutureInstant } from "@/lib/finance/dates";
import { accounts, isDebtType, shapeAccount, shapeTransaction, transactions, type TransactionDoc } from "./docs";
import { postDuePayments } from "./post-payments";
import { postDueRecurring } from "./post-recurring";

/** One pending transaction's effect on its account balances. */
async function applyBalance(store: Store, tx: TransactionDoc): Promise<void> {
  const acc = accounts(store);
  if (tx.type === "transfer" && tx.toAccountId) {
    const [sourceRaw, destRaw] = await Promise.all([acc.findById(tx.accountId), acc.findById(tx.toAccountId)]);
    const isDebtSource = isDebtType(sourceRaw ? shapeAccount(sourceRaw).type : undefined);
    const isDebtDest = isDebtType(destRaw ? shapeAccount(destRaw).type : undefined);
    await acc.batchUpdate([
      { filter: { _id: tx.accountId }, update: { $inc: { balance: isDebtSource ? tx.amount : -tx.amount } } },
      { filter: { _id: tx.toAccountId }, update: { $inc: { balance: isDebtDest ? -tx.amount : tx.amount } } },
    ]);
    return;
  }
  const raw = await acc.findById(tx.accountId);
  const isDebt = isDebtType(raw ? shapeAccount(raw).type : undefined);
  let balanceChange: number;
  if (isDebt) {
    balanceChange = tx.type === "credit" ? -tx.amount : tx.amount;
  } else {
    balanceChange = tx.type === "credit" ? tx.amount : -tx.amount;
  }
  await acc.updateById(tx.accountId, { $inc: { balance: balanceChange } });
}

/** "payments" are transfers into a card or debt account, which never pay more than is owed. */
type Kind = "payments" | "others";

/**
 * Apply every non-recurring transaction of one kind dated today or earlier (local calendar day)
 * that is not yet applied. A payment was stored with the amount asked for, since what is owed on
 * its day was not known then; it is cut to what is owed here, and stored as what was really paid.
 */
async function applyPendingTransactions(store: Store, now: Date, kind: Kind): Promise<void> {
  const txs = transactions(store);
  const acc = accounts(store);
  const due = { balanceApplied: false, isRecurring: { $ne: true }, date: { $lt: firstFutureInstant(now) } };
  const pending = await txs.find(due);
  if (pending.length === 0) return;
  const debtIds = new Set((await acc.find()).map(shapeAccount).filter((a) => isDebtType(a.type)).map((a) => a._id));
  const isPayment = (tx: TransactionDoc) => tx.type === "transfer" && !!tx.toAccountId && debtIds.has(tx.toAccountId);

  for (const doc of pending) {
    if (isPayment(shapeTransaction(doc)) !== (kind === "payments")) continue;
    const { _id } = doc;
    // Claim it before touching a balance (bug 9). Only the request whose conditional update
    // matched applies it; the claimed document is the one applied.
    const claimed = await txs.updateOne({ ...due, _id }, { $set: { balanceApplied: true } });
    if (!claimed) continue;
    const tx = shapeTransaction(claimed);
    if (tx.amount === 0) continue;

    try {
      let amount = tx.amount;
      if (isPayment(tx)) {
        const dest = await acc.findById(tx.toAccountId as string);
        if (dest) amount = Math.max(0, Math.min(amount, shapeAccount(dest).balance));
        if (amount < tx.amount) await txs.updateOne({ _id, balanceApplied: true }, { $set: { amount } });
      }
      if (amount > 0) await applyBalance(store, { ...tx, amount });
    } catch (error) {
      // Release the claim so a later request applies it, in full again
      try {
        await txs.updateOne({ _id, balanceApplied: true }, { $set: { balanceApplied: false, amount: tx.amount } });
      } catch {
        // The balance failure is the one reported; a failed release must not replace it
      }
      throw error;
    }
  }
}

/**
 * Bring stored balances up to today: apply pending transactions, post due recurring items, then
 * apply pending payments and post due plan payments, so every charge dated today or earlier counts
 * toward what is owed. Writes made here are not the request's own: a route may still answer 4xx
 * after them.
 */
export async function catchUp(store: Store, now: Date): Promise<void> {
  await applyPendingTransactions(store, now, "others");
  await postDueRecurring(store, now);
  await applyPendingTransactions(store, now, "payments");
  await postDuePayments(store, now);
}
