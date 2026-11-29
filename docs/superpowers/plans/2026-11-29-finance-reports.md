# Finance Reports Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Reports tab in Finance with Net worth, Spending, Budget and Goals sections.

**Architecture:** Balances are recorded once a day into a new `financeSnapshots` collection when the accounts list loads. `GET /api/net-worth` builds a series from those recordings, and rebuilds the time before the first one by running the projection engine backwards from it. `GET /api/summary/spending` returns a year of monthly spending by category from the same calculation Budget uses. The page reads these plus the existing budgets, goals and summary requests.

**Tech Stack:** Next.js 16 App Router, TypeScript, Zod, SWR, Recharts through `src/components/ui/chart.tsx`, Mongoose, node:test.

**Spec:** `docs/superpowers/specs/2026-11-29-finance-reports-design.md`

**One departure from the spec:** monthly spending is its own route, `GET /api/summary/spending?year=yyyy`, not new fields on the yearly summary. The fields and their meaning are the spec's. This leaves the annual summary's response, and so the Finance parity golden, untouched.

## Global Constraints

- Money is integer cents
- Handlers must not import `mongoose`, `next/server` or `src/lib/db.ts`; time from `ctx.now`
- Hooks reach data only through `fetcher` / `send`
- Finance imports nothing from other modules
- Recording must never fail a request, and happens only in `GET /api/accounts` and `GET /api/net-worth`
- An estimated point is always flagged `estimated: true` and drawn dashed
- Totals count a purchase once; per-category figures may overlap
- Sample data is fictional
- Never test against the live database or port 3030; scratch server on 3031 with Browser data
- Commit only when the owner says; stage by name; leave `tsconfig.json` alone

## Review Focus

1. No snapshot yet (first ever load): `GET /api/net-worth` records today and answers with at least one point (Task 3 test)
2. An account created after the oldest snapshot: absent from estimated points, present in recorded ones (Task 3 test)
3. The estimated series' last value equals the oldest snapshot's totals: no jump where dashed meets solid (Task 3 test)
4. Days with no visit: a wanted date between two snapshots takes the earlier one (Task 2 test)
5. Thinning never drops a month's last recorded day or anything within 90 days (Task 2 test)

---

### Task 1: Monthly spending by category

**Files:**
- Modify: `src/lib/finance/budget.ts` (extract the per-debit rule; add `spendingByMonth`), `src/lib/finance/budget.test.ts`, `src/lib/finance/api/projection-handlers.ts` (`getYearSpending`), `src/lib/finance/api/routes.ts`, `src/types/finance/summary.ts`
- Create: `src/app/api/summary/spending/route.ts`, `src/hooks/finance/use-year-spending.ts`
- Test: `src/lib/finance/api/projection-handlers.test.ts`

**Interfaces (produces):**

```ts
// src/types/finance/summary.ts
export interface MonthSpending { month: string /* yyyy-MM */; spent: number; expected: number;
  spentByTag: Record<string, number>; expectedByTag: Record<string, number> }
// src/lib/finance/budget.ts
export function spendingByMonth(days: Pick<DaySummary, "date" | "transactions">[], today: string): MonthSpending[]; // months present in `days`, in order
// GET /api/summary/spending?year=2026 -> { data: { year: number; months: MonthSpending[] } }  (always 12 months; 400 "Invalid year" unless 1970..2200)
export function useYearSpending(year: number): { months: MonthSpending[]; isLoading: boolean; isError: boolean };
```

- [ ] **Step 1: Failing tests:** `spendingByMonth` over the same fixture as the `budgetMonth` test gives, for `2026-11` with today `2026-11-15`: `spent 8400`, `expected 5000`, `spentByTag {food 6000, fun 2000, other 1500, pets 900}`, `expectedByTag {fun 5000}`; handler test: a debit of $40 tagged `spending` dated 3 Nov 2026 and a monthly $100 debit tagged `bills` from 1 Dec 2026 → November `spent 4000`, December `expected 10000`, twelve months, and `budgetMonth` for November agrees with `spentByTag`
- [ ] **Step 2:** Run → fail. **Step 3:** Implement (the handler runs `catchUp`, then the plain daily projection for the calendar year). **Step 4:** `npm test`, `npx tsc --noEmit`

### Task 2: Net worth figures (pure library)

**Files:**
- Create: `src/types/finance/net-worth.ts`, `src/lib/finance/net-worth.ts`
- Test: `src/lib/finance/net-worth.test.ts`

**Interfaces (produces):**

```ts
export type NetWorthRange = "30d" | "1y" | "all";
export interface BalanceSnapshot { _id: string; date: string; balances: Record<string, number>; createdAt: string; updatedAt: string }
export interface NetWorthPoint { date: string; assets: number; liabilities: number; netWorth: number; balances: Record<string, number>; estimated: boolean }
export interface NetWorthData { points: NetWorthPoint[]; firstRecorded: string | null; accounts: { _id: string; name: string; type: AccountType; isArchived: boolean }[] }

/** Days to delete: older than 90 days before `today`, and not the last recorded day of their month. */
export function snapshotsToDrop(dates: string[], today: string): string[];
/** The dates a range plots, oldest first, ending today. 30d: 30 days; 1y: 11 month-ends then today; all: month-ends from `earliest`'s month, then today. */
export function rangeDates(range: NetWorthRange, today: string, earliest: string): string[];
/** Assets (bank) and liabilities (card, debt) of the accounts known in `types`; others are left out. */
export function totalsOf(balances: Record<string, number>, types: Map<string, AccountType>): { assets: number; liabilities: number; netWorth: number };
/** One point per wanted date: from the latest snapshot on or before it, else from `rebuilt` (estimated); a date with neither is skipped. */
export function netWorthPoints(dates: string[], snapshots: Pick<BalanceSnapshot, "date" | "balances">[], rebuilt: Map<string, Record<string, number>>, types: Map<string, AccountType>): NetWorthPoint[];
```

- [ ] **Step 1: Failing tests** for each function, including Review Focus 4 and 5 and month-end dates across a year boundary and February
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `npm test`, `npx tsc --noEmit`

### Task 3: Recorded balances and the net worth API

**Files:**
- Create: `src/models/finance/Snapshot.ts`, `src/lib/finance/api/net-worth-handlers.ts`, `src/app/api/net-worth/route.ts`, `src/hooks/finance/use-net-worth.ts`
- Modify: `src/lib/data/store.ts` (`financeSnapshots: { unique: ["date"] }`), `src/lib/data/mongo-store.ts`, `src/lib/finance/api/docs.ts`, `src/lib/finance/api/routes.ts`, `src/lib/finance/api/account-handlers.ts` (`listAccounts` calls `recordSnapshot` after catch-up), `eslint.config.mjs` (`net-worth`), `src/models/owner-indexes.test.ts`, `scripts/auth/claim-data.ts`, `src/lib/data/test-support/isolation.ts` (a second snapshot inserted directly)
- Test: `src/lib/finance/api/net-worth-handlers.test.ts`

**Interfaces:**
- `recordSnapshot(store: Store, now: Date): Promise<void>`: never throws; inserts today's document or replaces its balances when they differ; on insert, deletes `snapshotsToDrop`
- `GET /api/net-worth?range=30d|1y|all` → `{ data: NetWorthData }`; 400 "Invalid range"; runs `catchUp` and `recordSnapshot` first
- Rebuild: `buildProjection` with each account's balance replaced by the oldest snapshot's (accounts not in it are left out), every stored transaction, `startDate` = the first wanted date, `endDate` = `today` = `firstRecorded`, daily; `rebuilt` maps each day before `firstRecorded` to its end-of-day balances
- `all` starts at the earliest transaction date (a recurring rule's start counts), at most five years before today; with no earlier transactions nothing is rebuilt
- `useNetWorth(range)` with `revalidateOnFocus: false`

- [ ] **Step 1: Failing tests:** listing accounts records today once and does not write again when nothing changed (`writes("financeSnapshots")`); a balance change the same day replaces it; a recording failure does not fail `GET /api/accounts`; Review Focus 1, 2, 3; `30d` gives daily points with the days before the first recording estimated; an archived account is listed with `isArchived: true` and stays in an older recorded point; bad range is 400
- [ ] **Step 2:** Run → fail. **Step 3:** Implement. **Step 4:** `npm test`, `npx tsc --noEmit`, eslint on touched paths

### Task 4: Reports page

**Files:**
- Create: `src/components/finance/reports/net-worth-section.tsx`, `spending-section.tsx`, `budget-section.tsx`, `goals-section.tsx`, `year-nav.tsx`
- Modify: `src/app/(app)/finance/reports/page.tsx` (the page, sections switched with `useTabParam`), `src/lib/modules.ts` (Reports, icon `BarChart3`, `end: true`, before Accounts), `src/app/(app)/finance/projections/page.tsx` (drop the `reports` view and its trigger; a linked `?view=reports` does `router.replace("/finance/reports?tab=spending")`), `src/app/(app)/finance/page.tsx` (link to `/finance/reports`)

Section behaviour is the spec's "Page" section. `ReportsPanel` is rendered unchanged inside Spending, without an account.

- [ ] **Step 1:** Implement. **Step 2:** `npm test`, `npx tsc --noEmit`, eslint on touched paths
- [ ] **Step 3:** Scratch server, Browser data, sample data reloaded: each section renders, the dashed estimated segment meets the solid one, year arrows work, the old Reports link lands on the new tab, Projections still opens on Overview; phone width

### Task 5: Sample data and notes

**Files:** `src/lib/demo/finance.ts`, `src/lib/demo/index.ts`, `src/lib/demo/demo.test.ts`, `CLAUDE.md` (local)

- [ ] **Step 1:** Extend `demo.test.ts`: after loading, `financeSnapshots` has today's document plus fictional ones for 7, 14 and 21 days ago, and `GET /api/net-worth?range=30d` has both estimated and recorded points → fails
- [ ] **Step 2:** Insert them directly after the Finance sample is loaded (balances derived from the sample accounts' loaded balances with small fictional offsets) → `npm test` passes
