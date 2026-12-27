// Account routes (R1–R6) as store-backed handlers, shared by the server and browser data modes.
// Served by src/app/api/accounts/route.ts and [accountId]/route.ts, which only call serve().
// Pure: no framework, browser or server imports (browser-reachable).

import { fail, invalid, isId, notFound, ok, type Handler } from "@/lib/data/api";
import { planFieldsToDb } from "@/lib/finance/account-plan-fields";
import { isFutureDated, localDateStr, toDateStr, todayStoredDate } from "@/lib/finance/dates";
import { accountArchiveSchema, accountSchema } from "@/lib/finance/validators";
import { goalKind } from "@/lib/finance/goals";
import type { Store } from "@/lib/data/store";
import type { AccountDeletePreview } from "@/types/finance/account";
import { applyChanges, transferReversal } from "./balance-changes";
import {
  accounts,
  assertId,
  goals,
  requiredText,
  shapeAccount,
  shapeTransaction,
  transactions,
  type AccountDoc,
  type TransactionDoc,
} from "./docs";
import { catchUp } from "./catch-up";
import { clearAccountLinks, clearTransactionLinks } from "./links";
import { recordSnapshot } from "./snapshots";

const ACCOUNT = "Account";

/** GET /api/accounts — apply pending transactions, post due payments, then list. */
export const listAccounts: Handler = async ({ store, query, now }) => {
  const type = query.get("type");
  const includeArchived = query.get("includeArchived") === "true";
  const filter: Record<string, unknown> = {};
  if (type) filter.type = type;
  if (!includeArchived) filter.isArchived = { $ne: true };

  const acc = accounts(store);
  // Apply pending transactions whose day has arrived, then post due plan payments (A1–A7)
  await catchUp(store, now);
  // Today's balances, for net worth history. Here only: nearly every Finance page lists accounts
  await recordSnapshot(store, now);

  const list = await acc.find(filter, { sort: { createdAt: -1 } }); // A8
  return ok(list.map(shapeAccount));
};

/** POST /api/accounts — create; a new loan asked to deposit funds credits its linked account. */
export const createAccount: Handler = async ({ store, body, now }) => {
  const parsed = accountSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);

  const data = parsed.data;
  const balanceInCents = Math.round(data.balance * 100);

  // A9: the stored document as Account.create builds it (depositFunds and dollar apr /
  // minimumPayment are not stored; schema defaults written; trim applied).
  const doc: Record<string, unknown> = {
    name: requiredText(data.name, "name"),
    type: data.type,
    balance: balanceInCents,
    currency: data.currency,
    isCash: false,
    isArchived: false,
  };
  if (data.creditLimit !== undefined) doc.creditLimit = Math.round(data.creditLimit * 100);
  if (data.isLoan !== undefined) doc.isLoan = data.isLoan;
  if (data.linkedAccountId !== undefined) {
    assertId(data.linkedAccountId);
    doc.linkedAccountId = data.linkedAccountId;
  }
  if (data.notes !== undefined) doc.notes = data.notes.trim();
  Object.assign(doc, planFieldsToDb(data).set);

  const acc = accounts(store);
  // Loan disbursement, only when asked. A linked account, asked to deposit or not, must be one of
  // this owner's: it is checked before anything is created.
  const disburse = data.depositFunds === true && data.type === "debt" && data.isLoan === true && !!data.linkedAccountId;
  if (data.linkedAccountId !== undefined) {
    const linkedAccount = await acc.findById(data.linkedAccountId); // A10
    if (!linkedAccount) return fail(400, disburse ? "Linked account not found for loan disbursement" : "Linked account not found");
  }

  const account = await acc.insert(doc as Omit<AccountDoc, "_id" | "createdAt" | "updatedAt">);

  if (disburse && account.linkedAccountId) {
    await acc.updateById(account.linkedAccountId, { $inc: { balance: balanceInCents } }); // A11

    // A12
    await transactions(store).insert({
      accountId: account._id,
      toAccountId: account.linkedAccountId,
      type: "transfer",
      amount: balanceInCents,
      description: `Loan disbursement from ${account.name}`,
      categoryTags: ["transfer"],
      date: todayStoredDate(now),
      isRecurring: false,
      balanceApplied: true,
    });
  }

  return ok(shapeAccount(account), 201);
};

/** GET /api/accounts/:accountId — catch up (pending transactions, due payments) first, then look up. */
export const getAccount: Handler = async ({ store, params, now }) => {
  await catchUp(store, now);
  if (!isId(params.accountId)) return notFound(ACCOUNT);
  const account = await accounts(store).findById(params.accountId); // A13
  return account ? ok(shapeAccount(account)) : notFound(ACCOUNT);
};

/** PUT /api/accounts/:accountId — fields left out of the body are kept; apr / minimumPayment null are removed. */
export const updateAccount: Handler = async ({ store, params, body }) => {
  if (!isId(params.accountId)) return notFound(ACCOUNT);
  const acc = accounts(store);
  const raw = await acc.findById(params.accountId); // A14
  if (!raw) return notFound(ACCOUNT);
  const existing = shapeAccount(raw);

  // Prevent changing the type of the Cash account. Reads the raw body as today: a JSON null
  // body throws here for the Cash account (500); an unparseable body (undefined) skips it.
  if (
    existing.isCash &&
    body !== undefined &&
    (body as { type?: unknown }).type &&
    (body as { type?: unknown }).type !== "bank"
  ) {
    return fail(400, "Cannot change the type of the Cash account");
  }

  const parsed = accountSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);

  const data = parsed.data;
  // A goal's kind follows the account type it was set on: savings on a bank, payoff on a card or loan
  if (goalKind(data.type) !== goalKind(existing.type) && (await goals(store).exists({ accountId: existing._id }))) {
    return fail(400, "Remove this account's goal first");
  }
  const plan = planFieldsToDb(data);
  if (data.linkedAccountId !== undefined) {
    assertId(data.linkedAccountId);
    // As on create: an account the owner does not have is never linked
    if (!(await acc.findById(data.linkedAccountId))) return fail(400, "Linked account not found");
  }
  const fields: Record<string, unknown> = {
    name: requiredText(data.name, "name"),
    type: data.type,
    balance: Math.round(data.balance * 100),
    currency: data.currency,
  };
  if (data.creditLimit !== undefined) fields.creditLimit = Math.round(data.creditLimit * 100);
  if (data.isLoan !== undefined) fields.isLoan = data.isLoan;
  if (data.linkedAccountId !== undefined) fields.linkedAccountId = data.linkedAccountId;
  if (data.notes !== undefined) fields.notes = data.notes.trim();
  Object.assign(fields, plan.set);

  // A15
  const updated = await acc.updateById(params.accountId, {
    $set: fields,
    ...(Object.keys(plan.unset).length ? { $unset: plan.unset } : {}),
  });
  return ok(updated ? shapeAccount(updated) : null);
};

/** PATCH /api/accounts/:accountId — archive or unarchive. */
export const archiveAccount: Handler = async ({ store, params, body }) => {
  if (!isId(params.accountId)) return notFound(ACCOUNT);
  const acc = accounts(store);
  const raw = await acc.findById(params.accountId); // A16
  if (!raw) return notFound(ACCOUNT);
  const account = shapeAccount(raw);

  const parsed = accountArchiveSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);

  if (account.isCash && parsed.data.isArchived) return fail(403, "The Cash account cannot be archived");

  const updated = await acc.updateById(params.accountId, { $set: { isArchived: parsed.data.isArchived } }); // A17
  return ok(updated ? shapeAccount(updated) : null);
};

/**
 * The transactions deleted with an account. Only a transfer is on the destination side: a debit or
 * credit with a stale toAccountId (bug 2) belongs to its own account and stays.
 */
async function ownedTransactions(store: Store, accountId: string): Promise<TransactionDoc[]> {
  const owned = { $or: [{ accountId }, { toAccountId: accountId, type: "transfer" }] };
  return (await transactions(store).find(owned, { sort: { date: 1 } })).map(shapeTransaction);
}

/**
 * What undoing `owned` does to the accounts that survive the delete, one entry per account whose
 * balance changes. Only one-time transfers already applied to balances: a recurring one's past
 * payments are not stored as amounts (they may have been capped), so they cannot be undone.
 */
async function survivorChanges(
  store: Store,
  accountId: string,
  owned: TransactionDoc[],
): Promise<{ account: AccountDoc; delta: number }[]> {
  const byId = new Map((await accounts(store).find()).map((a) => [a._id, shapeAccount(a)]));
  const deltas = new Map<string, number>();
  for (const t of owned) {
    if (t.type !== "transfer" || !t.toAccountId || t.isRecurring || !t.balanceApplied) continue;
    const undo = transferReversal(
      { accountId: t.accountId, toAccountId: t.toAccountId, amount: t.amount },
      byId.get(t.accountId)?.type,
      byId.get(t.toAccountId)?.type,
    );
    for (const c of undo) {
      if (c.accountId !== accountId) deltas.set(c.accountId, (deltas.get(c.accountId) ?? 0) + c.delta);
    }
  }
  return [...deltas].flatMap(([id, delta]) => {
    const account = byId.get(id);
    return account && delta !== 0 ? [{ account, delta }] : [];
  });
}

/** Still to come: a recurring transaction that has not ended, or a one-time one dated after today. */
function isActive(t: TransactionDoc, now: Date): boolean {
  if (!t.isRecurring) return isFutureDated(t.date, now);
  const end = t.recurrenceRule?.endDate;
  return !end || toDateStr(end) >= localDateStr(now);
}

/** GET /api/accounts/:accountId/delete-preview — what deleting the account would do. Writes nothing. */
export const previewAccountDelete: Handler = async ({ store, params, now }) => {
  if (!isId(params.accountId)) return notFound(ACCOUNT);
  const accountId = params.accountId;
  const raw = await accounts(store).findById(accountId);
  if (!raw) return notFound(ACCOUNT);
  if (shapeAccount(raw).isCash) return fail(403, "The Cash account cannot be deleted");

  const owned = await ownedTransactions(store, accountId);
  const active = owned.filter((t) => isActive(t, now));
  const changes = await survivorChanges(store, accountId, owned);
  const preview: AccountDeletePreview = {
    active,
    pastCount: owned.length - active.length,
    balanceChanges: changes.map(({ account, delta }) => ({
      accountId: account._id,
      name: account.name,
      currency: account.currency,
      before: account.balance,
      after: account.balance + delta,
    })),
    recurringKept: owned.some((t) => t.type === "transfer" && t.isRecurring && !!t.postedThrough),
  };
  return ok(preview);
};

/**
 * DELETE /api/accounts/:accountId — the account and every transaction on either side of it, then
 * every link to them on the documents that survive (bug 7). `?balances=reverse` first undoes the
 * deleted one-time transfers on the other accounts; `keep` (the default) leaves their balances.
 */
export const deleteAccount: Handler = async ({ store, params, query }) => {
  if (!isId(params.accountId)) return notFound(ACCOUNT);
  const accountId = params.accountId;
  const balances = query.get("balances") ?? "keep";
  if (balances !== "keep" && balances !== "reverse") return fail(400, "Invalid balances");
  const acc = accounts(store);
  const raw = await acc.findById(accountId); // A18
  if (!raw) return notFound(ACCOUNT);
  if (shapeAccount(raw).isCash) return fail(403, "The Cash account cannot be deleted");

  const owned = await ownedTransactions(store, accountId);
  if (balances === "reverse") {
    const changes = await survivorChanges(store, accountId, owned);
    await applyChanges(acc, changes.map(({ account, delta }) => ({ accountId: account._id, delta })));
  }

  const deletedIds = owned.map((t) => t._id);
  // Exactly the ones read: each has its links cleared below
  if (deletedIds.length > 0) await transactions(store).deleteMany({ _id: { $in: deletedIds } }); // A19
  await acc.deleteById(accountId); // A20
  await goals(store).deleteMany({ accountId });

  // Links are cleared after the deletes, so the deleted account is never written
  await clearTransactionLinks(store, deletedIds);
  await clearAccountLinks(store, accountId);

  return ok({ message: "Account and associated transactions deleted" });
};
