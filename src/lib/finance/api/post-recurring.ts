// Due occurrences of recurring transactions, posted to account balances over the Store, once
// each. Run by catchUp (catch-up.ts) after pending transactions are applied and before payment
// plans post, so a recurring charge counts toward what a plan payment finds owed.
// Payment-plan transfers are not handled here: post-payments.ts posts those.
// Pure: no framework, browser or server imports (browser-reachable).

import type { Store } from "@/lib/data/store";
import { localDateStr, toDateStr, toIso } from "@/lib/finance/dates";
import { dueOccurrences, type DueOccurrence } from "@/lib/finance/posting";
import { dayRank } from "@/lib/finance/same-day-order";
import { accounts, isDebtType, shapeAccount, shapeTransaction, transactions, type AccountDoc, type TransactionDoc } from "./docs";

/** What a batch of due occurrences does to each account's balance (cents), keyed by account id. */
function balanceChanges(
  tx: TransactionDoc,
  due: DueOccurrence[],
  byId: Map<string, AccountDoc>,
): Map<string, number> {
  const changes = new Map<string, number>();
  const source = byId.get(tx.accountId);
  const dest = tx.type === "transfer" && tx.toAccountId ? byId.get(tx.toAccountId) : undefined;
  // An item on a missing or archived account is processed but moves nothing
  if (!source || source.isArchived) return changes;
  if (tx.type === "transfer" && (!dest || dest.isArchived || dest._id === source._id)) return changes;

  // A payment (a transfer into, or a credit on, a card or debt account) never pays more than is owed
  const paid = tx.type === "transfer" ? dest! : tx.type === "credit" && isDebtType(source.type) ? source : undefined;
  let owed = paid && isDebtType(paid.type) ? paid.balance : Infinity;
  let total = 0;
  for (const o of due) {
    const amount = Math.max(0, Math.min(o.amount, owed));
    owed -= amount;
    total += amount;
  }
  if (total === 0) return changes;

  if (dest) {
    changes.set(source._id, isDebtType(source.type) ? total : -total);
    changes.set(dest._id, isDebtType(dest.type) ? -total : total);
  } else {
    // A balance counts money held on a bank account and money owed on a card or debt account
    const adds = isDebtType(source.type) ? tx.type === "debit" : tx.type === "credit";
    changes.set(source._id, adds ? total : -total);
  }
  return changes;
}

/**
 * Post every due, not-yet-posted occurrence of each recurring transaction that is not a payment
 * plan's transfer: income and transfers in full, payments capped at what is owed. `postedThrough`
 * means "processed through", and each batch is claimed with a conditional update on it, so
 * concurrent requests cannot post an occurrence twice.
 *
 * A transaction seen for the first time (no `postedThrough`) is marked as processed through
 * today and posts from tomorrow: its occurrences up to today are taken as already in the
 * balance, which is what the stored balance meant before posting existed and what it means
 * for an item just added. Nothing is backfilled.
 */
export async function postDueRecurring(store: Store, now: Date): Promise<void> {
  const acc = accounts(store);
  const txs = transactions(store);
  const today = localDateStr(now);

  const byId = new Map((await acc.find()).map((a) => [a._id, shapeAccount(a)]));
  // A plan's transfer pays the account that links it. One edited to pay another account is no longer
  // that plan's payment: post-payments.ts skips it, so it is posted here
  const isPlanPayment = (tx: TransactionDoc) =>
    tx.type === "transfer" && !!tx.toAccountId && byId.get(tx.toAccountId)?.paymentTransactionId === tx._id;
  const isDebt = (id: string | undefined) => isDebtType(id ? byId.get(id)?.type : undefined);
  const rank = (t: TransactionDoc) =>
    dayRank({ type: t.type, onDebtAccount: isDebt(t.accountId), toDebtAccount: isDebt(t.toAccountId) });

  // Income, then transfers and charges, then payments: a payment is capped by what the earlier
  // ones leave owed. Oldest first within a kind.
  const recurring = (await txs.find({ isRecurring: true }))
    .filter((raw) => raw.recurrenceRule)
    .map((raw) => ({ raw, tx: shapeTransaction(raw) }))
    .filter(({ tx }) => !isPlanPayment(tx))
    .sort((a, b) => rank(a.tx) - rank(b.tx) || (a.tx.createdAt ?? "").localeCompare(b.tx.createdAt ?? "") || a.tx._id.localeCompare(b.tx._id));

  for (const { raw, tx } of recurring) {
    const rule = tx.recurrenceRule!;
    const previous = tx.postedThrough ?? null;
    const due = dueOccurrences(
      {
        frequency: rule.frequency,
        interval: rule.interval,
        startDate: toDateStr(rule.startDate),
        endDate: rule.endDate ? toDateStr(rule.endDate) : null,
        dayOfWeek: rule.dayOfWeek,
        dayOfMonth: rule.dayOfMonth,
        daysOfMonth: rule.daysOfMonth,
      },
      tx.amountSchedule,
      tx.amount,
      // A first sight has nothing due: it only records where posting starts
      toDateStr(previous ?? today),
      today,
    );
    if (due.length === 0 && previous) continue;
    const through = due.length > 0 ? due[due.length - 1].date : today;
    const changes = balanceChanges(tx, due, byId);

    // Claim the batch first; if another request already moved postedThrough, skip
    const claimed = await txs.updateOne(
      { _id: tx._id, postedThrough: previous }, // null matches null or missing
      { $set: { postedThrough: toIso(through) } },
    );
    if (!claimed || changes.size === 0) continue;

    try {
      await acc.batchUpdate([...changes].map(([id, cents]) => ({ filter: { _id: id }, update: { $inc: { balance: cents } } })));
    } catch (error) {
      // Give the batch back: postedThrough returns to what it was (missing stays missing), and only
      // if no other request has moved it since
      try {
        await txs.updateOne(
          { _id: tx._id, postedThrough: toIso(through) },
          raw.postedThrough === undefined ? { $unset: { postedThrough: 1 } } : { $set: { postedThrough: previous } },
        );
      } catch {
        // The posting failure is the one reported; a failed release must not replace it
      }
      throw error;
    }
    // Later items in this run see these balances
    for (const [id, cents] of changes) {
      const account = byId.get(id)!;
      byId.set(id, { ...account, balance: account.balance + cents });
    }
  }
}
