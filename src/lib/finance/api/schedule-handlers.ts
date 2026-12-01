// The Budget planner's route for a recurring transaction's dated amount changes.
// Served by src/app/api/transactions/[transactionId]/schedule/, which only calls serve().
// Pure: no framework, browser or server imports (browser-reachable).

import { fail, isId, ok, type Handler } from "@/lib/data/api";
import { amountOn } from "@/lib/finance/amount-schedule";
import { localDateStr, toDateStr, toIso } from "@/lib/finance/dates";
import { amountScheduleSchema, type AmountScheduleInput } from "@/lib/finance/validators";
import { accounts, loadProfile, saveTransaction, shapeTransaction, transactions } from "./docs";

const toCents = (dollars: number) => Math.round(dollars * 100);

/**
 * PUT /api/transactions/:transactionId/schedule — replaces a recurring transaction's dated
 * amount changes: "from this date each occurrence is this much".
 *
 * Refused for a transaction the Datasheet (Salary, Rent) or a payment plan manages: its amounts
 * are written from there. The first change is kept at or before the series' start, holding the
 * amount it had until then, so an occurrence before a later change keeps its old amount. A list
 * that says one amount throughout is stored as the plain amount with no changes.
 */
export const setAmountSchedule: Handler = async ({ store, params, body, now }) => {
  if (!isId(params.transactionId)) return fail(404, "Transaction not found");
  let validated: AmountScheduleInput;
  try {
    validated = amountScheduleSchema.parse(body);
  } catch (error) {
    if (error instanceof Error && error.name === "ZodError") {
      return fail(400, "Validation failed", JSON.parse(JSON.stringify(error)));
    }
    throw error;
  }

  const raw = await transactions(store).findById(params.transactionId);
  if (!raw) return fail(404, "Transaction not found");
  const tx = shapeTransaction(raw);
  if (!tx.isRecurring || !tx.recurrenceRule) return fail(400, "Only a recurring transaction has amount changes");

  const profile = await loadProfile(store);
  if (profile.salaryTransactionId === tx._id || profile.rentTransactionId === tx._id) {
    return fail(409, "The Datasheet manages this transaction's amounts");
  }
  if (await accounts(store).exists({ paymentTransactionId: tx._id })) {
    return fail(409, "A payment plan manages this transaction's amounts");
  }

  // One entry per day, the later one given wins, in date order
  const byDay = new Map<string, number>();
  for (const e of validated.entries) byDay.set(e.effectiveDate, toCents(e.amount));
  const entries = [...byDay].map(([effectiveDate, amount]) => ({ effectiveDate, amount })).sort((a, b) => a.effectiveDate.localeCompare(b.effectiveDate));

  const start = toDateStr(tx.recurrenceRule.startDate);
  const today = localDateStr(now);
  if (entries.length > 0 && entries[0].effectiveDate > start) {
    // What the series paid from its start: its old changes if it had any, else its plain amount
    entries.unshift({ effectiveDate: start, amount: amountOn(tx.amount, tx.amountSchedule, start) });
  }

  if (entries.length === 0 || entries.every((e) => e.amount === entries[0].amount)) {
    const amount = entries.length > 0 ? entries[0].amount : amountOn(tx.amount, tx.amountSchedule, today);
    await transactions(store).updateById(tx._id, { $set: { amount }, $unset: { amountSchedule: 1 } });
  } else {
    await saveTransaction(store, raw, {
      amountSchedule: entries.map((e) => ({ effectiveDate: toIso(e.effectiveDate), amount: e.amount })),
      amount: amountOn(entries[0].amount, entries, today),
    });
  }
  const saved = await transactions(store).findById(tx._id);
  return saved ? ok(shapeTransaction(saved)) : fail(404, "Transaction not found");
};
