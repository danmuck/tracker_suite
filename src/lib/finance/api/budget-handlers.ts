// Budget routes as store-backed handlers, shared by the server and browser data modes.
// Served by src/app/api/budgets/, whose route files only call serve().
// Pure: no framework, browser or server imports (browser-reachable).

import { fail, ok, type Handler } from "@/lib/data/api";
import { hasAnyTarget, withTarget } from "@/lib/finance/budget";
import { budgetTargetSchema, type BudgetTargetInput } from "@/lib/finance/validators";
import { ensureDefaultCategories } from "./category-handlers";
import { budgets, categories, shapeBudget } from "./docs";

/** GET /api/budgets — every category's targets, by category name. */
export const listBudgets: Handler = async ({ store }) => {
  const list = await budgets(store).find({}, { sort: { category: 1, _id: 1 } });
  return ok({ data: list.map(shapeBudget) });
};

/**
 * PUT /api/budgets/:category — from month `from` onward the target is `cents` (null = none).
 * Earlier months keep what they had; later changes are dropped. A budget left with no amount
 * at all is deleted.
 */
export const setBudgetTarget: Handler = async ({ store, params, body }) => {
  let validated: BudgetTargetInput;
  try {
    validated = budgetTargetSchema.parse(body);
  } catch (error) {
    if (error instanceof Error && error.name === "ZodError") {
      return fail(400, "Validation failed", JSON.parse(JSON.stringify(error)));
    }
    throw error;
  }

  // Matched as category names are stored: trimmed and lowercased
  const category = params.category.trim().toLowerCase();
  await ensureDefaultCategories(store);
  if (category === "" || !(await categories(store).exists({ name: category }))) {
    return fail(400, "Unknown category");
  }

  const col = budgets(store);
  const existing = await col.findOne({ category });
  const targets = withTarget(existing ? shapeBudget(existing).targets : [], validated.from, validated.cents);

  if (!hasAnyTarget(targets)) {
    if (existing) await col.deleteById(existing._id);
    return ok({ deleted: true });
  }
  const saved = existing
    ? await col.updateById(existing._id, { $set: { targets } })
    : await col.insert({ category, targets });
  if (!saved) return ok({ deleted: true }); // removed by another request in between
  return ok({ data: shapeBudget(saved) });
};
