// Weekly limit routes as store-backed handlers, shared by the server and browser data modes.
// Served by src/app/api/weekly-limits/, whose route files only call serve().
// Pure: no framework, browser or server imports (browser-reachable).

import { fail, ok, type Handler } from "@/lib/data/api";
import { OVERALL_SCOPE, hasAnyLimit, isDay, normalizeSteps } from "@/lib/finance/weekly-budget";
import { weeklyLimitSchema, type WeeklyLimitInput } from "@/lib/finance/validators";
import { ensureDefaultCategories } from "./category-handlers";
import { categories, shapeWeeklyLimit, weeklyLimits } from "./docs";

// Categories that are not purchases: a limit on them would never fill
const NOT_SPENDING = new Set(["transfer"]);

/** GET /api/weekly-limits — every limit with its dated changes, the overall one first. */
export const listWeeklyLimits: Handler = async ({ store }) => {
  const list = await weeklyLimits(store).find({}, { sort: { scope: 1, _id: 1 } });
  return ok({ data: list.map(shapeWeeklyLimit) });
};

/**
 * PUT /api/weekly-limits/:scope — replaces the limit's whole list of dated changes. The scope is
 * "_overall" or a category name. Each change is moved to the Sunday of its week. A limit left
 * with no amount or percent at all is deleted.
 */
export const setWeeklyLimit: Handler = async ({ store, params, body }) => {
  let validated: WeeklyLimitInput;
  try {
    validated = weeklyLimitSchema.parse(body);
  } catch (error) {
    if (error instanceof Error && error.name === "ZodError") {
      return fail(400, "Validation failed", JSON.parse(JSON.stringify(error)));
    }
    throw error;
  }
  const badDay = validated.steps.find((s) => !isDay(s.from));
  if (badDay) return fail(400, `${badDay.from} is not a real date`);

  // Matched as category names are stored: trimmed and lowercased
  const scope = params.scope.trim().toLowerCase();
  if (scope !== OVERALL_SCOPE) {
    await ensureDefaultCategories(store);
    if (scope === "" || NOT_SPENDING.has(scope) || !(await categories(store).exists({ name: scope }))) {
      return fail(400, "Unknown category");
    }
  }

  const col = weeklyLimits(store);
  const existing = await col.findOne({ scope });
  const steps = normalizeSteps(validated.steps);

  if (!hasAnyLimit(steps)) {
    if (existing) await col.deleteById(existing._id);
    return ok({ deleted: true });
  }
  const saved = existing ? await col.updateById(existing._id, { $set: { steps } }) : await col.insert({ scope, steps });
  if (!saved) return ok({ deleted: true }); // removed by another request in between
  return ok({ data: shapeWeeklyLimit(saved) });
};
