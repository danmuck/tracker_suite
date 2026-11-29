# Finance budget

First of four pieces agreed on 2026-11-29: Budget, Goals, Reports, Alerts and digest. Each gets its
own design note. This one covers Budget only.

Already asked for in later pieces (not part of this one):

- Goals is its own tab
- Reports holds net worth history and spending trends, and reports on budgets and goals
- Alerts stay where they are (the Alerts tab inside Projections). That tab takes the colour of its
  highest-priority alert, so a red alert draws the eye (done 2026-11-29). New alerts and the
  digest build on that list

## Intent

A monthly spending target per category, with spent against planned, so overspending shows while
the month is still in progress. Reports will later chart budget against actual over time, so a
past month must keep the target it had.

## Goals

- Page `/finance/budget`, its own tab
- One month at a time; previous / next / Today as on the Calendar; month kept in `?month=yyyy-MM`
- A target is set once per category and carries forward to later months
- Changing or removing a target applies from the month being viewed onward; earlier months keep
  the target they had
- Each budgeted category shows target, spent, expected, left, and a bar
- Spending in categories with no target is listed, with a way to set one
- Works in My data and Browser data; sample data includes a few targets

## Non-goals

- Rollover of unspent money into the next month
- Budgets for income, transfers or loan payments
- A separate target for a single month (a "bigger December") other than by changing it and
  changing it back
- Alerts when a budget is passed (the Alerts piece)
- A main category per transaction

## Anti-goals

- Changing a target must never alter how an earlier month reads
- The total spent must never be the sum of the rows: a purchase with two categories would be
  counted twice

## Decided with the owner

- A purchase counts in full against each of its categories (as today's category chart does)
- Targets are stored as a standing amount with dated changes (approach B below)
- Budget is its own tab

## Approaches (how targets are stored)

1. One standing target per category. Simplest, but raising a target rewrites every past month.
2. **Standing target with dated changes** (picked). Each category keeps a list of "from this month
   the target is X". Past months keep their target; rollover could be added later.
3. A target per category per month, copied forward. Most flexible, most upkeep.

## Design

### Stored data

Collection `financeBudgets`, one document per category, unique on `category`:

```ts
interface Budget {
  _id: string;
  category: string;            // category name, lowercase, as in transaction categoryTags
  targets: BudgetTarget[];     // sorted by `from`, at most one entry per month
}
interface BudgetTarget {
  from: string;                // "yyyy-MM": first month this applies to
  cents: number | null;        // positive integer; null = no target from this month on
}
```

The target for a month is the entry with the latest `from` that is not after that month. No entry,
or `null`, means the category is not budgeted that month.

Mongoose model `src/models/finance/Budget.ts` with a required `ownerId` and a unique index
`{ ownerId, category }`, as the other Finance schemas have today (`serve()` already scopes the
store by owner). Register it everywhere a unique-per-owner collection is listed: `COLLECTIONS`
(`unique: ["category"]`), `mongo-store.ts` and `MODELS`, the skip list in
`src/models/owner-indexes.test.ts`, the table in `scripts/auth/claim-data.ts`, and
`src/lib/data/isolation.test.ts`.

### API

Handlers in `src/lib/finance/api/budget-handlers.ts`, in `financeRoutes`, wrapped as the others
are. New API folder `src/app/api/budgets/` (add it to `MODULE_API_DIRS`).

- `GET /api/budgets` returns every budget document
- `PUT /api/budgets/:category` with `{ from: "yyyy-MM", cents: number | null }` sets the target
  from that month onward: it replaces an entry with the same `from`, drops every later entry, and
  creates the document if there is none. If no entry with a number is left, the document is
  deleted. Answers the stored document, or `{ deleted: true }`

Validation (Zod, before any write): `from` is a real `yyyy-MM`; `cents` is `null` or an integer
from 1 to 100,000,000; `category`, trimmed and lowercased as category names are, is the name of an
existing category (400 otherwise). Entries are read and rewritten whole in the handler; no store
query reaches into the `targets` array. The hook encodes the category in the path.

Edge cases (builder's calls):

- `cents: null` for a category with no document answers `{ deleted: true }`
- Two first-time writes for one category at once: the loser gets dispatch's 409

### Figures

Pure and tested in `src/lib/finance/budget.ts`. Spending comes from the monthly summary the
Calendar uses (`useSummary("monthly", …)`), which never reads the sandbox:

- Only `debit` transactions that the user entered count (`sourceTransactionId` is set). Transfers
  (loan payments included), credits, and the engine's own projected interest lines do not
- "Today" is the browser's local day, as on the Calendar
- **Spent**: debits dated today or earlier, at `amount`. **Expected**: debits dated after today,
  at the planned figure (`originalAmount ?? amount`), not the engine's capped one
- Tags are matched to categories in lowercase. A debit adds its full amount to each of its tags.
  A debit with no tags goes under `other`
- **Left** = target − spent − expected (can be negative)
- The tiles cover budgeted categories only: Budgeted is the sum of this month's targets; Spent and
  Expected count each debit once if at least one of its tags has a target this month
- Spending with no budgeted tag is totalled separately, above the "Not budgeted" list (each debit
  once)

### Page

`src/app/(app)/finance/budget/page.tsx`, components under `src/components/finance/budget/`, hook
`src/hooks/finance/use-budgets.ts` (through `fetcher` / `send` only).

- Month controls centered, as on the Calendar
- Stat tiles: Budgeted, Spent, Expected, Left
- One row per budgeted category, in category colour: name, a bar (spent solid, expected lighter),
  "spent of target", and left. The bar is red once spent passes the target, amber when spent plus
  expected passes it
- Row actions: change target, remove target; both apply from the viewed month onward and say so
- "Not budgeted" list: tags with spending this month and no target. A tag that is a category has
  "Set a target"; a tag that is not a category is listed without it
- "Add budget" picks a category without a target (leaving out `transfer`) and an amount in dollars
- A note under the totals when any purchase this month has more than one category: rows can add
  up to more than total spent
- Empty state when no targets exist

Tab order (builder's call, owner can change): Dashboard, Calendar, Budget, Projections on the
left; Accounts, Transactions, Datasheet on the right.

## Left to the builder

- Whether budget steps join the Finance parity scenario or get their own handler tests
- Exact wording, bar styling and phone layout
- Sample targets in `src/lib/demo/finance.ts` (fictional). Visitors who already loaded sample data
  see the empty state until they load it again
