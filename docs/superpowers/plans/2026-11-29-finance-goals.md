# Finance Goals Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Goals tab in Finance: a savings or payoff target per account with progress and the projected date it is reached.

**Architecture:** Goals are stored in a new `financeGoals` collection (one per account). `GET /api/goals` runs the existing projection engine from today (two years, then ten if a goal is still open) and returns each goal with a computed status. The engine's day loop is first indexed by day so a long window is affordable; its results must not change.

**Tech Stack:** Next.js 16 App Router, TypeScript, Zod, SWR, Mongoose (server store), node:test.

**Spec:** `docs/superpowers/specs/2026-11-29-finance-goals-design.md`

## Global Constraints

- Money is integer cents; forms and request bodies use dollars where the spec says `targetDollars`
- Handlers must not import `mongoose`, `next/server` or `src/lib/db.ts`; time comes from `ctx.now`; validate everything before the first write
- Hooks reach data only through `fetcher` / `send`
- Finance imports nothing from other modules
- The engine change must not alter any projection result: `npm test` (projection tests and the Finance parity transcript) is the proof
- Goals never read the projection sandbox
- Sample data is fictional
- Never test against the live database or port 3030; scratch server on 3031 with Browser data
- Commit only when the owner says; stage by name; leave `tsconfig.json` alone

## Review Focus

1. A goal on an archived account: listed, `reachedOn: null`, no crash (Task 3 test)
2. A savings goal whose balance never reaches the target in ten years: `reachedOn: null`, `onTrack: false` with a target date, `lateDays: null` (Tasks 2 and 3 tests)
3. A goal that was reached and then dipped: back to a projected date (Task 2 test)
4. Deleting an account that has a goal removes the goal; changing its type across bank / liability is refused (Task 3 tests)
5. A target date of today or earlier, and an impossible date such as `2027-02-30`, are 400s (Task 3 test)

---

### Task 1: Index the engine's day loop

**Files:**
- Modify: `src/lib/finance/projection-engine.ts` (the day loop's `allProjected.filter((t) => t.date === dateStr)`)
- Test: `src/lib/finance/projection-speed.test.ts`

- [ ] **Step 1:** Write `projection-speed.test.ts`: 60 monthly recurring rules over 4 accounts, ten-year daily window, assert it completes in under 2000 ms (generous) → run, note the current time
- [ ] **Step 2:** Before the loop build `Map<string, ProjectedTransaction[]>` from `allProjected` in its existing order; in the loop use a copy of that day's list, then the same sort (stable, so ties keep today's order)
- [ ] **Step 3:** `npm test` → every existing test passes unchanged; the speed test passes with margin

### Task 2: Goal figures (pure library)

**Files:**
- Create: `src/types/finance/goal.ts`, `src/lib/finance/goals.ts`
- Test: `src/lib/finance/goals.test.ts`

**Interfaces (produces):**

```ts
// src/types/finance/goal.ts
export type GoalKind = "save" | "payoff";
export interface Goal { _id: string; name: string; accountId: string; kind: GoalKind; targetCents: number;
  startCents: number; startDate: string; targetDate: string | null; createdAt: string; updatedAt: string }
export interface GoalStatus { currentCents: number; progress: number; reached: boolean;
  reachedOn: string | null; onTrack: boolean | null; lateDays: number | null }
export type GoalWithStatus = Goal & { status: GoalStatus; accountName: string };

// src/lib/finance/goals.ts
export function goalKind(accountType: "bank" | "credit_card" | "debt"): GoalKind;
export function isReached(goal: Pick<Goal, "kind" | "targetCents">, balance: number): boolean;
export function goalProgress(goal: Pick<Goal, "kind" | "targetCents" | "startCents">, balance: number): number;
/** First day whose end-of-day balance meets the target; days are in date order. */
export function firstReached(goal: Pick<Goal, "kind" | "targetCents" | "accountId">, days: { date: string; balances: Record<string, number> }[]): string | null;
export function goalStatus(goal: Goal, currentCents: number, reachedOn: string | null): GoalStatus;
```

- [ ] **Step 1: Failing tests:** `goalKind`; save progress `start 2000, target 10000, balance 6000` → 0.5, clamped at 0 and 1, start ≥ target → 1; payoff `start 8000, balance 2000` → 0.75, start 0 → 1; `firstReached` picks the first qualifying day and null when none or the account is missing from balances; `goalStatus`: reached → `reachedOn/onTrack/lateDays` all null whatever was passed; with `targetDate "2027-06-01"` and `reachedOn "2027-05-20"` → onTrack true, lateDays null; `reachedOn "2027-06-11"` → false, 10; `reachedOn null` → false, null; no target date → onTrack null
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `npm test`, `npx tsc --noEmit`

### Task 3: Stored goals and API

**Files:**
- Create: `src/models/finance/Goal.ts`, `src/lib/finance/api/goal-handlers.ts`, `src/app/api/goals/route.ts`, `src/app/api/goals/[goalId]/route.ts`
- Modify: `src/lib/data/store.ts` (`financeGoals: { unique: ["accountId"] }`), `src/lib/data/mongo-store.ts`, `src/lib/finance/api/docs.ts` (`goals(store)`, `GoalDoc`), `src/lib/finance/api/routes.ts`, `src/lib/finance/validators.ts` (`goalCreateSchema`, `goalUpdateSchema`), `src/lib/finance/api/account-handlers.ts` (delete the goal in `deleteAccount`; refuse a bank ↔ liability type change while a goal exists), `src/lib/finance/api/projection-handlers.ts` (export a `projectAhead(store, now, endDateStr)` that runs the unfiltered, sandbox-free projection from today), `eslint.config.mjs`, `src/models/owner-indexes.test.ts`, `scripts/auth/claim-data.ts`
- Test: `src/lib/finance/api/goal-handlers.test.ts`

**Interfaces:**
- Consumes: Task 2's functions and types
- Produces: `GET /api/goals` → `{ data: GoalWithStatus[] }` by name then `_id`; `POST /api/goals` `{ name, accountId, targetDollars?, targetDate? }` → 201 `{ data: Goal }`; `PUT /api/goals/:goalId` `{ name?, targetDollars?, targetDate? }` → `{ data: Goal }` (404 unknown); `DELETE /api/goals/:goalId` → `{ success: true }` (404 unknown)
- Errors (400): "Validation failed"; "Account not found"; "Account is archived"; "This account already has a goal"; "Already reached"; "Target date must be after today"; from account PUT: "Remove this account's goal first"
- `GET` and `POST` call `catchUp` first. `GET` projects two years ahead; if any unreached goal on an active account has no date, ten years. No projection when no goal needs one

- [ ] **Step 1: Failing tests** (`setup()` from `test-helpers`): create save and payoff goals and read back kind, `startCents`, `startDate`; each 400 above leaves the collection unchanged; a monthly recurring credit of 100000 on a bank at 200000 with target 500000 → `reachedOn` is the third occurrence's date, and equals the first day `GET /api/projections` shows that balance; payoff goal's `reachedOn` equals `summary.payoffDates[account]` from `GET /api/projections` over the same span; a goal with no income → `reachedOn: null`; archived account → listed, `reachedOn: null`; PUT changes name / target / date and rejects a past date; DELETE; account delete removes the goal; account type change refused
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `npm test`, `npx tsc --noEmit`, eslint on touched paths

### Task 4: Hook, page, tab

**Files:**
- Create: `src/hooks/finance/use-goals.ts`, `src/app/(app)/finance/goals/page.tsx`, `src/components/finance/goals/goal-card.tsx`, `src/components/finance/goals/goal-dialog.tsx`
- Modify: `src/lib/modules.ts` (Goals after Budget, icon `Target`)

**Interfaces:** `useGoals(): { goals: GoalWithStatus[], isLoading, isError }` with `revalidateOnFocus: false`; `createGoal`, `updateGoal`, `deleteGoal` via `send`.

Page behaviour is the spec's "Page" section. After a write, `mutate(() => true)` and a toast.

- [ ] **Step 1:** Implement. **Step 2:** `npm test`, `npx tsc --noEmit`, eslint
- [ ] **Step 3:** Scratch server, Browser data: add a savings goal and a payoff goal, edit, remove; compare one reached-on date with the Projections tab; phone width

### Task 5: Sample data and notes

**Files:** `src/lib/demo/finance.ts`, `src/lib/demo/index.ts`, `src/lib/demo/demo.test.ts`, `CLAUDE.md` (local)

- [ ] **Step 1:** Extend `demo.test.ts`: the sample has a save goal on "Rainy Day Savings" and a payoff goal on "Auto Loan" → fails
- [ ] **Step 2:** Add them through `POST /api/goals`; clear `financeGoals` with the other Finance collections → `npm test` passes (isolation tests need two records per owner in every collection)
