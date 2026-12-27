// Route table for the Finance API, dispatched against a Store.
// Pure: no framework, browser or server imports (browser-reachable).

import type { Handler, RouteDef } from "@/lib/data/api";
import { ConflictError } from "@/lib/data/store";
import {
  archiveAccount,
  createAccount,
  deleteAccount,
  getAccount,
  listAccounts,
  previewAccountDelete,
  updateAccount,
} from "./account-handlers";
import { listBudgets, setBudgetTarget } from "./budget-handlers";
import { createCategory, listCategories } from "./category-handlers";
import { ensureCashAccount } from "./docs";
import { createGoal, deleteGoal, listGoals, updateGoal } from "./goal-handlers";
import { getNetWorth } from "./net-worth-handlers";
import { getPlan, setupPlan, unlinkPlan, updatePlan } from "./payment-plan-handlers";
import { getProfile, mergeRent, saveProfile } from "./profile-handlers";
import { getProjection, getSummary, getYearSpending, postProjection } from "./projection-handlers";
import { setAmountSchedule } from "./schedule-handlers";
import {
  createTransaction,
  deleteTransaction,
  getTransaction,
  listTransactions,
  updateTransaction,
} from "./transaction-handlers";
import { listWeeklyLimits, setWeeklyLimit } from "./weekly-limit-handlers";

/** Every Finance route ensures the Cash account first, as connectDB's seed does on the server. */
const withCash =
  (handler: Handler): Handler =>
  async (ctx) => {
    await ensureCashAccount(ctx.store);
    return handler(ctx);
  };

/**
 * A unique-index race stays a plain error (the route's 500 failure string, as today)
 * instead of dispatch's 409 for ConflictError.
 */
const noConflict =
  (handler: Handler): Handler =>
  async (ctx) => {
    try {
      return await handler(ctx);
    } catch (error) {
      if (error instanceof ConflictError) throw new Error(error.message);
      throw error;
    }
  };

export const financeRoutes: RouteDef[] = [
  { method: "GET", path: "/api/accounts", handler: withCash(listAccounts), failure: "Failed to fetch accounts" },
  { method: "POST", path: "/api/accounts", handler: withCash(createAccount), failure: "Failed to create account" },
  { method: "GET", path: "/api/accounts/:accountId", handler: withCash(getAccount), failure: "Failed to fetch account" },
  { method: "PUT", path: "/api/accounts/:accountId", handler: withCash(updateAccount), failure: "Failed to update account" },
  { method: "PATCH", path: "/api/accounts/:accountId", handler: withCash(archiveAccount), failure: "Failed to update account" },
  { method: "DELETE", path: "/api/accounts/:accountId", handler: withCash(deleteAccount), failure: "Failed to delete account" },
  { method: "GET", path: "/api/accounts/:accountId/delete-preview", handler: withCash(previewAccountDelete), failure: "Failed to check the account's transactions" },
  { method: "GET", path: "/api/accounts/:accountId/payment-plan", handler: withCash(getPlan), failure: "Failed to update payment plan" },
  { method: "POST", path: "/api/accounts/:accountId/payment-plan", handler: withCash(setupPlan), failure: "Failed to update payment plan" },
  { method: "PUT", path: "/api/accounts/:accountId/payment-plan", handler: withCash(updatePlan), failure: "Failed to update payment plan" },
  { method: "DELETE", path: "/api/accounts/:accountId/payment-plan", handler: withCash(unlinkPlan), failure: "Failed to update payment plan" },
  { method: "GET", path: "/api/transactions", handler: withCash(listTransactions), failure: "Failed to fetch transactions" },
  { method: "POST", path: "/api/transactions", handler: withCash(createTransaction), failure: "Failed to create transaction" },
  { method: "GET", path: "/api/transactions/:transactionId", handler: withCash(getTransaction), failure: "Failed to fetch transaction" },
  { method: "PUT", path: "/api/transactions/:transactionId", handler: withCash(updateTransaction), failure: "Failed to update transaction" },
  { method: "DELETE", path: "/api/transactions/:transactionId", handler: withCash(deleteTransaction), failure: "Failed to delete transaction" },
  { method: "PUT", path: "/api/transactions/:transactionId/schedule", handler: withCash(setAmountSchedule), failure: "Failed to update the amount changes" },
  { method: "GET", path: "/api/categories", handler: withCash(noConflict(listCategories)), failure: "Failed to fetch categories" },
  { method: "POST", path: "/api/categories", handler: withCash(noConflict(createCategory)), failure: "Failed to create category" },
  { method: "GET", path: "/api/budgets", handler: withCash(listBudgets), failure: "Failed to fetch budgets" },
  { method: "PUT", path: "/api/budgets/:category", handler: withCash(setBudgetTarget), failure: "Failed to update budget" },
  { method: "GET", path: "/api/weekly-limits", handler: withCash(listWeeklyLimits), failure: "Failed to fetch weekly limits" },
  { method: "PUT", path: "/api/weekly-limits/:scope", handler: withCash(setWeeklyLimit), failure: "Failed to update weekly limit" },
  { method: "GET", path: "/api/goals", handler: withCash(listGoals), failure: "Failed to fetch goals" },
  { method: "POST", path: "/api/goals", handler: withCash(createGoal), failure: "Failed to create goal" },
  { method: "PUT", path: "/api/goals/:goalId", handler: withCash(updateGoal), failure: "Failed to update goal" },
  { method: "DELETE", path: "/api/goals/:goalId", handler: withCash(deleteGoal), failure: "Failed to delete goal" },
  { method: "GET", path: "/api/projections", handler: withCash(getProjection), failure: "Failed to generate projections" },
  { method: "POST", path: "/api/projections", handler: withCash(postProjection), failure: "Failed to generate projections" },
  { method: "GET", path: "/api/summary", handler: withCash(getSummary), failure: "Failed to generate summary" },
  { method: "GET", path: "/api/net-worth", handler: withCash(getNetWorth), failure: "Failed to build net worth history" },
  { method: "GET", path: "/api/summary/spending", handler: withCash(getYearSpending), failure: "Failed to generate spending" },
  { method: "GET", path: "/api/finance-profile", handler: withCash(getProfile), failure: "Failed to load profile" },
  { method: "PUT", path: "/api/finance-profile", handler: withCash(saveProfile), failure: "Failed to save profile" },
  { method: "POST", path: "/api/finance-profile/merge-rent", handler: withCash(mergeRent), failure: "Failed to merge rent" },
];
