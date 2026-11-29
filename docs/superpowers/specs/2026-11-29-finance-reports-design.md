# Finance reports

Third of four pieces agreed on 2026-11-29 (Budget, Goals, Reports, Alerts and digest). Budget and
Goals are built.

## Intent

One place to look back: how net worth has moved, where money goes month to month, how each month
landed against its budget, and how goals are coming along. Today Reports is a view inside
Projections with two charts for a single period.

## Goals

- Page `/finance/reports`, its own tab, first of the right-hand group (Reports, Accounts,
  Transactions, Datasheet), with four sections: Net worth, Spending, Budget, Goals (`?tab=`)
- Net worth: assets, debts and net worth over time, from recorded balances where they exist and
  rebuilt figures before that, the rebuilt part drawn dashed and labelled "estimated"
- Balances are recorded once per day the app is used
- Spending: a year of monthly spending by category, with averages and month-on-month change; the
  existing category pie and income-against-expenses chart move here
- Budget: months against budgeted categories for a year, spent against target
- Goals: each goal's account balance since the goal was set, against its target
- The Reports view inside Projections is removed; `/finance/projections?view=reports` leads to
  the new tab
- Works in My data and Browser data

## Non-goals

- Investment performance, benchmarks, export to CSV or PDF
- Recording balances on days the app is not opened, or on every balance change
- Editing or deleting recorded balances
- Net worth on the home dashboard (can follow)
- Alerts (the next piece)

## Anti-goals

- An estimated figure shown as if it were recorded
- Recording that makes ordinary page loads slower or writes on every request
- Spending totals that count a purchase twice (per-category figures may overlap; totals may not)

## Decided with the owner

- Net worth history uses both sources, with the rebuilt part marked estimated
- Balances are recorded daily on use (approach 1 below)
- Reports is its own tab

## Approaches (when balances are recorded)

1. **Once a day, on use** (picked). The Finance catch-up step saves every account's balance for
   today; later requests that day replace it. One place, works in both data sources. Days without
   a visit have no point.
2. On every balance change. Complete, but balances change in many handlers and a missed one
   corrupts history silently.
3. A scheduled job. No gaps, but the app has no scheduler and Browser data cannot run one.

## Design

### Recorded balances

Collection `financeSnapshots`, unique on `date`:

```ts
interface BalanceSnapshot {
  _id: string;
  date: string;                       // yyyy-MM-dd, the local day
  balances: Record<string, number>;   // accountId -> cents, every account that is not archived
}
```

`recordSnapshot(store, now)` runs in one place: `GET /api/accounts` (`listAccounts`), after its
catch-up. Nearly every Finance page makes that request, and it keeps the cost off the other nine
catch-up callers. It reads the accounts that are not archived and today's document, and writes
only when there is no document for today or the balances differ. It never throws into the
request: a failure to record is swallowed (a unique conflict from a concurrent request means the
other request recorded it). A change made after the day's last visit is picked up on the next
visit that day, or not at all; that is accepted.

Thinning: when today's document is first created, days more than 90 days old are reduced to the
last recorded day of each month (`snapshotsToDrop(dates, today)` in `net-worth.ts`, tested), so
browser storage holds about three months of days plus one point per older month.

Existing tests are unaffected: write-count assertions count `accounts`, `transactions` and
`financeProfile` only, and parity compares response bodies. Mongoose model with
required `ownerId`, unique `{ ownerId, date }`, registered everywhere `financeGoals` is.

### Net worth

`GET /api/net-worth?range=30d|1y|all` →

```ts
{ data: {
    points: { date: string; assets: number; liabilities: number; netWorth: number;
              balances: Record<string, number>; estimated: boolean }[];   // oldest first
    firstRecorded: string | null;       // date of the oldest snapshot
    accounts: { _id: string; name: string; type: AccountType; isArchived: boolean }[];
} }
```

- `30d`: one point per day; `1y` and `all`: one point per month, the last value in that month
  (today's for the current month)
- A point on or after `firstRecorded` comes from the latest snapshot on or before its date;
  `estimated: false`
- A point before `firstRecorded` is rebuilt; `estimated: true`. The engine only rewinds from the
  balances it is given, treated as of `today`, so the rebuild calls `buildProjection` with each
  account's balance replaced by the oldest snapshot's, `today` and `endDate` set to
  `firstRecorded`, monthly granularity, and every transaction dated on or before `firstRecorded`.
  The walk then ends exactly on the oldest snapshot, so the dashed line meets the solid one
- Accepted under the "estimated" label: accounts not in the oldest snapshot are left out of the
  rebuilt part; a transaction entered later with an earlier date is rewound as if it had been in
  the snapshot; balance edits made by hand and past interest are not seen
- An account that was recorded and is archived today stays in the past totals it was part of
  (history is what was true then) and is listed in `accounts` with `isArchived: true`. From the
  day it is archived it is no longer recorded, so net worth steps on that day, as the totals do
  everywhere else
- `all` starts at the month of the earliest transaction, at most five years back. With no
  transactions and no earlier snapshot, the series is just the recorded points
- Assets are bank balances, liabilities are card and debt balances, as `computeAccountTotals`
  does; accounts in a snapshot that no longer exist are left out
- Pure point-building logic lives in `src/lib/finance/net-worth.ts` with tests

### Yearly summary: spending by category per month

`MonthSummary` gains:

```ts
// Debits the user entered. "spent" is dated today or earlier at `amount`; "expected" is dated
// after today at `originalAmount ?? amount`. Totals count each debit once; the by-tag maps put
// its full amount under each lowercased tag (untagged under "other").
spent: number;
expected: number;
spentByTag: Record<string, number>;
expectedByTag: Record<string, number>;
```

They are built by one helper shared with `budgetMonth` (`src/lib/finance/budget.ts`), so Budget
and Reports cannot disagree. The engine's interest lines, transfers and credits are left out, as
in Budget. A past month is all spent, a future month all expected, the current month both. With
`accountId` the fields cover that account's debits, like the rest of the summary.

Parity: step R16 (`GET /api/summary?view=annual`) gains these fields. Regenerate that step's
golden body in-process and confirm the diff is only the four new fields per month.
`/api/net-worth` does not join the scenario; it has its own handler tests.

### Page

`src/app/(app)/finance/reports/page.tsx` (replacing the redirect), components under
`src/components/finance/reports/`, hooks `use-net-worth.ts` and the existing `useSummary`,
`useBudgets`, `useGoals`. Charts use the existing chart components.

- **Net worth:** range buttons; lines for assets, debts, net worth; estimated segment dashed with
  an "Estimated before <date>" note; tiles for net worth now and change over the range; a table of
  accounts with balance at the start and end of the range. With fewer than two points, a note
  that history builds from today
- **Spending:** year arrows; stacked monthly bars by category (spent solid, expected lighter); a
  table per category with spent this year, monthly average over the months that have ended, and
  the last ended month against the one before ("—" when the year has no earlier month); below it
  the existing pie and income-against-expenses chart with their week / month / year switch
  (`reports-panel.tsx`, moved). The moved charts cover all accounts: the Reports page has no
  account filter
- **Budget:** year arrows; a grid of months by budgeted category, each cell "spent / target",
  empty when the category had no target that month. Red only when spent has passed the target;
  a future month shows expected, dimmed, and is never red. A bottom row gives each month's sum of
  targets (no spent total there: per-category figures can overlap)
- **Goals:** per goal, a small line of the account's balance from the goal's start date (from the
  net worth points) with the target as a reference line, plus the status line from the Goals
  tab. Empty states link to Budget and Goals when there are none
- Tab `{ href: "/finance/reports", label: "Reports", icon: BarChart3, end: true }` before
  Accounts. Projections drops `reports` from `VIEWS`, so a stored `reports` view falls back to
  Overview; a linked `?view=reports` is sent to `/finance/reports?tab=spending` with a client
  `router.replace` (the static build has no server redirects). The Finance dashboard's link to
  the old address is updated

## Left to the builder

- How `balances` is stored in Mongoose (Mixed or Map) so that both stores return a plain object
- Chart styling, table density, phone layout
- Whether the rebuilt series reuses `project()` / the summary handler or calls the engine directly
- Sample data: a few past snapshots (fictional), inserted directly into the store since handlers
  only record today, so the demo's net worth chart shows a recorded segment. The isolation
  fixture needs two snapshots per owner the same way
