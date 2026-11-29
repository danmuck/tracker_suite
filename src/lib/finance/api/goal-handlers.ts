// Goal routes as store-backed handlers, shared by the server and browser data modes.
// Served by src/app/api/goals/, whose route files only call serve().
// Pure: no framework, browser or server imports (browser-reachable).

import { addYears } from "date-fns";
import { fail, invalid, isId, notFound, ok, type Handler } from "@/lib/data/api";
import { fromDateStr, localDateStr, toDateStr } from "@/lib/finance/dates";
import { firstReached, goalKind, goalStatus, isReached } from "@/lib/finance/goals";
import { goalCreateSchema, goalUpdateSchema } from "@/lib/finance/validators";
import type { Goal, GoalWithStatus } from "@/types/finance/goal";
import { catchUp } from "./catch-up";
import { accounts, goals, shapeAccount } from "./docs";
import { projectAhead } from "./projection-handlers";

const GOAL = "Goal";
/** Most goals are reached soon: look this far first, and only then the whole horizon */
const NEAR_YEARS = 2;
export const GOAL_HORIZON_YEARS = 10;

const yearsAhead = (today: string, years: number) => toDateStr(addYears(fromDateStr(today), years));
/** A real calendar date, after `today` */
const laterDate = (date: string, today: string) => toDateStr(fromDateStr(date)) === date && date > today;

/**
 * GET /api/goals — every goal with today's balance, its progress and the first projected day it
 * is reached. Runs the same projection as GET /api/projections (never the sandbox), after the
 * same catch-up, and only as far ahead as the open goals need.
 */
export const listGoals: Handler = async ({ store, now }) => {
  await catchUp(store, now);
  const list = await goals(store).find({}, { sort: { name: 1, _id: 1 } });
  const byId = new Map((await accounts(store).find()).map((a) => [a._id, shapeAccount(a)]));
  const today = localDateStr(now);

  // Goals still open on an account the projection covers
  const open = (g: Goal) => {
    const account = byId.get(g.accountId);
    return !!account && !account.isArchived && !isReached(g, account.balance);
  };
  const reachedOn = new Map<string, string | null>();
  for (const years of [NEAR_YEARS, GOAL_HORIZON_YEARS]) {
    const waiting = list.filter((g) => open(g) && !reachedOn.get(g._id));
    if (waiting.length === 0) break;
    const { timeline } = await projectAhead(store, now, yearsAhead(today, years));
    for (const g of waiting) reachedOn.set(g._id, firstReached(g, timeline));
  }

  const data: GoalWithStatus[] = list.map((g) => {
    const account = byId.get(g.accountId);
    return {
      ...g,
      accountName: account?.name ?? "",
      status: goalStatus(g, account?.balance ?? g.startCents, reachedOn.get(g._id) ?? null),
    };
  });
  return ok({ data });
};

/** POST /api/goals — one goal per account; its kind and starting balance come from the account. */
export const createGoal: Handler = async ({ store, body, now }) => {
  const parsed = goalCreateSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const { name, accountId, targetDollars, targetDate } = parsed.data;
  const today = localDateStr(now);

  await catchUp(store, now); // so the starting balance is today's
  const raw = isId(accountId) ? await accounts(store).findById(accountId) : null;
  if (!raw) return fail(400, "Account not found");
  const account = shapeAccount(raw);
  if (account.isArchived) return fail(400, "Account is archived");
  if (await goals(store).exists({ accountId })) return fail(400, "This account already has a goal");

  const kind = goalKind(account.type);
  if (kind === "save" && targetDollars === undefined) return fail(400, "A target amount is required");
  const targetCents = kind === "save" ? Math.round(targetDollars! * 100) : 0;
  if (isReached({ kind, targetCents }, account.balance)) return fail(400, "Already reached");
  if (targetDate != null && !laterDate(targetDate, today)) return fail(400, "Target date must be after today");

  const goal = await goals(store).insert({
    name,
    accountId,
    kind,
    targetCents,
    startCents: account.balance,
    startDate: today,
    targetDate: targetDate ?? null,
  });
  return ok({ data: goal }, 201);
};

/** PUT /api/goals/:goalId — name, target and target date. The account, kind and start never change. */
export const updateGoal: Handler = async ({ store, params, body, now }) => {
  if (!isId(params.goalId)) return notFound(GOAL);
  const existing = await goals(store).findById(params.goalId);
  if (!existing) return notFound(GOAL);
  const parsed = goalUpdateSchema.safeParse(body);
  if (!parsed.success) return invalid(parsed.error);
  const { name, targetDollars, targetDate } = parsed.data;

  const set: Partial<Goal> = {};
  if (name !== undefined) set.name = name;
  if (targetDollars !== undefined && existing.kind === "save") {
    const targetCents = Math.round(targetDollars * 100);
    const account = await accounts(store).findById(existing.accountId);
    if (account && isReached({ kind: "save", targetCents }, shapeAccount(account).balance)) return fail(400, "Already reached");
    set.targetCents = targetCents;
  }
  if (targetDate !== undefined) {
    if (targetDate !== null && !laterDate(targetDate, localDateStr(now))) return fail(400, "Target date must be after today");
    set.targetDate = targetDate;
  }
  if (Object.keys(set).length === 0) return ok({ data: existing });

  const updated = await goals(store).updateById(existing._id, { $set: set });
  return updated ? ok({ data: updated }) : notFound(GOAL);
};

/** DELETE /api/goals/:goalId */
export const deleteGoal: Handler = async ({ store, params }) => {
  if (!isId(params.goalId)) return notFound(GOAL);
  const deleted = await goals(store).deleteById(params.goalId);
  return deleted ? ok({ success: true }) : notFound(GOAL);
};
