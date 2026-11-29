# Finance Budget Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Budget tab in Finance: a monthly spending target per category with spent, expected and left.

**Architecture:** Targets are stored per category as dated changes in a new `financeBudgets` collection, served by store-backed handlers so both data sources work. Spending is not stored: the page computes it in a pure library from the monthly summary the Calendar already fetches.

**Tech Stack:** Next.js 16 App Router, TypeScript, Zod, SWR, Mongoose (server store), node:test.

**Spec:** `docs/superpowers/specs/2026-11-29-finance-budget-design.md`

## Global Constraints

- Money is integer cents; forms show dollars (`centsToDollars` / `dollarsToCents`)
- Handlers must not import `mongoose`, `next/server` or `src/lib/db.ts`; validate everything before the first write
- Hooks reach data only through `fetcher` / `send` in `src/hooks/request.ts`
- Finance imports nothing from other modules
- No store query reaches into the `targets` array (the browser store throws on a dotted path across an array)
- Sample data is fictional
- Never test against the live database or port 3030; scratch server on 3031 with Browser data
- Stage files by name; commit on `dev`; leave `tsconfig.json` alone
- Checks: `npm test`, `npx tsc --noEmit`, `npx eslint <paths>`

## Review Focus

1. A target changed in an earlier month while later changes exist: later entries are dropped, earlier months unchanged (Task 2 test)
2. A purchase tagged with two budgeted categories: each row gets the full amount, the tile counts it once (Task 1 test)
3. Tags in mixed case (`Food` vs `food`) land on one row (Task 1 test)
4. A capped projected purchase (`amount: 0`, `originalAmount` set) still shows its planned figure as expected (Task 1 test)
5. A category name with a space or slash in the path (`PUT /api/budgets/eating%20out`) (Task 2 test)

---

### Task 1: Budget figures (pure library)

**Files:**
- Create: `src/types/finance/budget.ts`, `src/lib/finance/budget.ts`
- Test: `src/lib/finance/budget.test.ts`

**Interfaces (produces):**

```ts
// src/types/finance/budget.ts
export interface BudgetTarget { from: string; cents: number | null }
export interface Budget { _id: string; category: string; targets: BudgetTarget[]; createdAt?: string; updatedAt?: string }

// src/lib/finance/budget.ts
export function targetFor(budget: Pick<Budget, "targets">, month: string): number | null;
/** New targets list after "from this month the target is cents": replaces same-month entry, drops later ones, sorted. */
export function withTarget(targets: BudgetTarget[], from: string, cents: number | null): BudgetTarget[];
/** True when some entry has a number */
export function hasAnyTarget(targets: BudgetTarget[]): boolean;
export interface BudgetRow { category: string; target: number; spent: number; expected: number; left: number }
export interface UnbudgetedRow { tag: string; spent: number; expected: number }
export interface BudgetMonth {
  rows: BudgetRow[];                 // budgeted this month, by category name
  unbudgeted: UnbudgetedRow[];       // tags with spending and no target, largest first
  totals: { budgeted: number; spent: number; expected: number; left: number };
  unbudgetedTotal: { spent: number; expected: number };  // debits with no budgeted tag, each once
  overlaps: boolean;                 // some counted debit has more than one tag
}
export function budgetMonth(budgets: Budget[], days: Pick<DaySummary, "date" | "transactions">[], month: string, today: string): BudgetMonth;
```

Rules (from the spec): count only `type === "debit"` with `sourceTransactionId`; spent = dated `<= today` at `amount`; expected = dated `> today` at `originalAmount ?? amount`; tags lowercased and de-duplicated per transaction; no tags → `other`; rows include budgeted categories with no spending; `left = target − spent − expected`.

- [ ] **Step 1: Write failing tests** in `budget.test.ts`:
  - `targetFor`: `[{from:"2026-03",cents:5000},{from:"2026-06",cents:null},{from:"2026-09",cents:8000}]` → `2026-02` null, `2026-03` 5000, `2026-05` 5000, `2026-06` null, `2026-10` 8000
  - `withTarget` on that list with `("2026-05", 6000)` → `[{2026-03,5000},{2026-05,6000}]`; with `("2026-03", 7000)` → `[{2026-03,7000}]`; `hasAnyTarget([{from:"2026-03",cents:null}])` false
  - `budgetMonth` with budgets `food` 30000 and `fun` 10000 from `2026-11`, today `2026-11-15`, debits: 4000 `["Food"]` on 11-03; 2000 `["food","fun"]` on 11-10; 5000 `["fun"]` on 11-20 with `amount: 0, originalAmount: 5000`; 1500 `[]` on 11-05; 900 `["pets"]` on 11-06; a debit `["interest"]` with no `sourceTransactionId`; a transfer; a credit. Assert rows `food {30000, 6000, 0, 24000}`, `fun {10000, 2000, 5000, 3000}`; totals `{budgeted 40000, spent 6000, expected 5000, left 29000}`; unbudgeted `[other 1500, pets 900]`; `unbudgetedTotal {spent 2400, expected 0}`; `overlaps` true
- [ ] **Step 2: Run** `node --test src/lib/finance/budget.test.ts` via `npm test` → fails (module missing)
- [ ] **Step 3: Implement** the types and functions
- [ ] **Step 4: Run** `npm test` → pass; `npx tsc --noEmit`
- [ ] **Step 5: Commit** `feat(finance): budget figures`

### Task 2: Stored targets and API

**Files:**
- Create: `src/models/finance/Budget.ts`, `src/lib/finance/api/budget-handlers.ts`, `src/app/api/budgets/route.ts`, `src/app/api/budgets/[category]/route.ts`
- Modify: `src/lib/data/store.ts` (`COLLECTIONS.financeBudgets: { unique: ["category"] }`), `src/lib/data/mongo-store.ts`, `src/lib/finance/api/docs.ts` (`budgets(store)` accessor, `BudgetDoc`), `src/lib/finance/api/routes.ts`, `src/lib/finance/validators.ts` (`budgetTargetSchema`), `eslint.config.mjs` (`budgets` in `MODULE_API_DIRS.finance`), `src/models/owner-indexes.test.ts`, `scripts/auth/claim-data.ts`, and whatever `isolation.test.ts` / `routes-match-files.test.ts` need for a new collection
- Test: `src/lib/finance/api/budget-handlers.test.ts`

**Interfaces:**
- Consumes: `withTarget`, `hasAnyTarget`, `Budget` from Task 1
- Produces: `GET /api/budgets` → `{ data: Budget[] }` sorted by category; `PUT /api/budgets/:category` body `{ from, cents }` → `{ data: Budget }` or `{ deleted: true }`
- `budgetTargetSchema`: `from` matches `^\d{4}-(0[1-9]|1[0-2])$`; `cents` `null` or int 1…100_000_000
- Model: `ownerId` required, `category` (trim, lowercase), `targets: [{ from, cents }]` (no `_id` on entries), unique index `{ ownerId: 1, category: 1 }`
- Routes use `withCash` like the others; `failure` strings "Failed to fetch budgets" / "Failed to update budget". No `noConflict`: a race answers 409

- [ ] **Step 1: Write failing tests** (pattern of `category-handlers.test.ts`, `setup()` from `test-helpers`):
  - empty list; PUT `food` `{from:"2026-11",cents:30000}` → 200 with one target; GET lists it
  - PUT `{from:"2026-12",cents:35000}` then `{from:"2026-11",cents:20000}` → targets `[{2026-11,20000}]`
  - PUT `{from:"2026-12",cents:null}` keeps the document with two entries; PUT `{from:"2026-11",cents:null}` → `{ deleted: true }` and the collection is empty; `null` on a category with no document → `{ deleted: true }`
  - 400 "Validation failed" for `from: "2026-13"`, `cents: 0`, `cents: 12.5`; 400 "Unknown category" for `nope`; in each case the collection is unchanged
  - path `/api/budgets/%20Food%20` stores `food`; after creating category `eating out`, `PUT /api/budgets/eating%20out` works
- [ ] **Step 2: Run** `npm test` → the new tests fail
- [ ] **Step 3: Implement** model, registrations, schema, handlers, routes, route files
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`, `npx eslint src/lib/finance src/lib/data src/models src/app/api/budgets eslint.config.mjs` → pass (guards `browser-safe-imports`, `routes-match-files`, `owner-indexes`, `isolation` included)
- [ ] **Step 5: Commit** `feat(finance): budget targets API`

### Task 3: Hook, page, tab

**Files:**
- Create: `src/hooks/finance/use-budgets.ts`, `src/app/(app)/finance/budget/page.tsx`, `src/components/finance/budget/budget-row.tsx`, `src/components/finance/budget/target-dialog.tsx`
- Modify: `src/lib/modules.ts` (Budget after Calendar, icon `PiggyBank`), `src/lib/modules.test.ts` if it lists tabs

**Interfaces:**
- Consumes: `budgetMonth`, `targetFor`; `parseMonth`, `shiftMonth` from `src/lib/finance/calendar.ts`; `useSummary("monthly", date)`; `useCategories`
- Produces: `useBudgets(): { budgets, isLoading, isError }`; `setBudgetTarget(category, from, cents | null)` (PUT via `send`, path encoded with `encodeURIComponent`)

Page behaviour is the spec's "Page" section. Month controls copy the Calendar's. After a write, `mutate(() => true)` and a toast. "Change" and "Remove" dialogs state "Applies from <Month yyyy> onward". Bar: spent solid in the category colour, expected at 40% opacity; red when spent > target, amber when spent + expected > target.

- [ ] **Step 1:** Implement hook, components, page, nav item
- [ ] **Step 2: Run** `npm test` (includes `no-direct-fetch`), `npx tsc --noEmit`, `npx eslint` on the new paths
- [ ] **Step 3:** Scratch server on 3031, Browser data, load sample data: add a target, change it in a later month, go back and confirm the earlier month kept its figure, remove it; check phone width and dark mode
- [ ] **Step 4: Commit** `feat(finance): budget tab`

### Task 4: Sample data and docs

**Files:**
- Modify: `src/lib/demo/finance.ts` / `src/lib/demo/index.ts` (three or four fictional targets on default categories such as `spending`, `bills`, `subscriptions`, from the month before the demo's current month; clear `financeBudgets` where the other Finance collections are cleared), `src/lib/demo/demo.test.ts`, `CLAUDE.md` (local only: Budget in the Finance notes and API folder list)

- [ ] **Step 1:** Extend `demo.test.ts` to assert the sample has budgets and each names an existing category → fails
- [ ] **Step 2:** Add the sample targets → `npm test` passes
- [ ] **Step 3:** Full checks, reload sample data on the scratch server and confirm the Budget tab is populated
- [ ] **Step 4: Commit** `feat(finance): sample budget targets`
