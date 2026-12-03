# Finance goals

Second of four pieces agreed on 2026-11-29 (Budget, Goals, Reports, Alerts and digest). Budget is
built (`2026-11-29-finance-budget-design.md`).

## Intent

Name a target for an account ("Rainy Day Savings reaches $15,000", "Auto Loan paid off"), see how
far along it is, and see the date it will be reached given the income, spending and payments
already scheduled. Reports and Alerts will later read the same figures.

## Goals

- Page `/finance/goals`, its own tab, after Budget
- A savings goal on a bank or cash account: reach a target balance
- A payoff goal on a credit card or debt account: owe nothing
- At most one goal per account
- Each goal shows name, account, progress since it was set, the current figure against the
  target, and the date it is reached
- An optional target date; with one, the goal says whether it is on track or how late
- A reached goal stays listed as reached until it is removed
- Works in My data and Browser data; sample data includes one of each kind

## Non-goals

- Several goals sharing one account, or assigning money to a goal by hand
- A goal across several accounts (total savings, net worth)
- Suggested contributions ("save $X a month to make it")
- What-if: goals never read the projection sandbox
- Alerts when a goal slips (the Alerts piece); charts of goal history (the Reports piece)

## Anti-goals

- A reached-on date that disagrees with the Projections tab for the same account
- A guess when the projection never gets there: say it is not reached within the horizon

## Decided with the owner

- A goal tracks a whole account's balance
- Payoff goals are included; a target date is optional
- The reached-on date is worked out on the server, in the goals request (approach 2 below)
- Goals is its own tab

## Approaches (where the reached-on date comes from)

1. In the browser, from a long `GET /api/projections`. No new server logic, but ten years of days
   is a very large response, so only month precision would be practical.
2. **On the server, in `GET /api/goals`** (picked). The projection runs once per request and only
   the answers come back. Exact day; one source for the page, Reports, the dashboard and alerts.
3. Remaining amount divided by average monthly saving. Ignores the schedule and would disagree
   with Projections.

## Design

### Stored data

Collection `financeGoals`, unique on `accountId`:

```ts
interface Goal {
  _id: string;
  name: string;               // 1–60 characters, trimmed
  accountId: string;
  kind: "save" | "payoff";    // set by the handler from the account type, not by the client
  targetCents: number;        // save: positive integer; payoff: always 0
  startCents: number;         // the account balance when the goal was created (owed, for payoff)
  startDate: string;          // yyyy-MM-dd, the local day it was created
  targetDate: string | null;  // yyyy-MM-dd, optional
}
```

Mongoose model `src/models/finance/Goal.ts` with required `ownerId` and unique index
`{ ownerId, accountId }`, registered everywhere `financeBudgets` is.

### Figures

Pure and tested in `src/lib/finance/goals.ts`:

```ts
interface GoalStatus {
  currentCents: number;       // the account balance today (owed, for payoff)
  progress: number;           // 0..1, from startCents toward the target; 1 when reached
  reached: boolean;           // save: current >= target; payoff: current <= 0
  reachedOn: string | null;   // yyyy-MM-dd: the first projected day whose end-of-day balance
                              // meets the target; null when already reached, or never within
                              // the horizon
  onTrack: boolean | null;    // null when reached or without a target date; else
                              // reachedOn != null && reachedOn <= targetDate
  lateDays: number | null;    // days past targetDate when not on track and reachedOn is known
}
```

- Progress for save: `(current − start) / (target − start)`; for payoff: `(start − current) /
  start`; clamped to 0..1. If the start already met the target, progress is 1
- Balances are end of day, as the Projections tab shows them. For payoff this is the engine's own
  `payoffDates` rule: the first day the end-of-day owed is 0 or less (a card paid in full each
  month counts as paid off on its payment day)
- No reached date is stored. `reached` reflects today's balance; a goal that dips below its target
  again goes back to showing a projected date
- The current balance is the stored account balance after catch-up. Since 2026-12-01 catch-up
  posts every recurring transaction to the stored balance on its day (`post-recurring.ts`), as it
  already did for payment-plan payments, so progress moves as recurring transfers arrive as well
  as when the account balance is updated

### API

Handlers in `src/lib/finance/api/goal-handlers.ts`, in `financeRoutes`; API folder
`src/app/api/goals/` (add `goals` to `MODULE_API_DIRS`).

- `GET /api/goals` → `{ data: (Goal & { status: GoalStatus; accountName: string })[] }`, by name.
  Runs one daily projection from today to today + 10 years over every account, with no sandbox,
  prepared the same way `GET /api/projections` prepares its input, and reads each goal's
  account from it. No projection is run when there are no goals or every goal is reached. A
  goal whose account is archived is still listed, with `reachedOn: null`
- `GET` and `POST` run `catchUp` first, as `GET /api/projections` does, so balances are today's
- `POST /api/goals` `{ name, accountId, targetDollars?, targetDate? }` → 201. `kind` comes from
  the account type; `targetDollars` is required for save (0.01 to 100,000,000) and ignored for
  payoff; `startCents` and `startDate` are taken from the account and the clock (`ctx.now`)
- `PUT /api/goals/:goalId` `{ name?, targetDollars?, targetDate? }`. The account, kind and start
  cannot change
- `DELETE /api/goals/:goalId`
- Deleting an account deletes its goal (with the other link clean-up in
  `src/lib/finance/api/links.ts`)

Validation before any write: the account exists and is not archived; no other goal on it (400
"This account already has a goal"); `targetDate`, when given, is a real date after today; a save
target must be above the current balance at creation, and a payoff goal needs something owed
(400 "Already reached").

An account's type cannot be changed between bank and card / debt while it has a goal (400 from
`PUT /api/accounts/:id`: "Remove this account's goal first"). The goal delete on account delete
goes in `deleteAccount`, after the account is removed.

### Cost

A ten-year daily projection is too slow as the engine stands: measured at 0.6 s for 30 recurring
rules and 3.6 s for 120, because every day re-filters every expanded entry
(`projection-engine.ts`, the day loop). In Browser data that would run on the main thread.

- Index the expanded entries by day once in the engine. Behaviour must not change: the Finance
  parity transcript and the projection tests are the proof
- The goals handler projects in one-year windows from today and stops once every goal has a
  date, up to ten years, continuing from the engine's carried balances. If the engine cannot
  continue a window exactly, project the whole span instead
- Budget for the builder: `GET /api/goals` with 60 recurring rules answers in under 300 ms when
  goals are reached within two years, and under 1 s at the full ten. Add a timing test with
  generous limits
- The hook does not refresh on window focus

### Page

`src/app/(app)/finance/goals/page.tsx`, components under `src/components/finance/goals/`, hook
`src/hooks/finance/use-goals.ts`.

- A card per goal: name, account, kind; progress bar; "$4,200 of $15,000" (payoff: "$3,100 still
  owed, from $9,800"); "Reached on 14 Mar 2028", "Reached", or "Not reached within 10 years at
  your current schedule"; with a target date, "On track for 1 Jun 2028" or "About 3 months late"
- One line under the list: dates follow your scheduled transactions, as on Projections; interest
  earned on savings is not included
- Edit and Remove on each card; "Add goal" picks an account that has no goal
- Empty state with "Add goal"
- Tab order: Dashboard, Calendar, Budget, Goals, Projections on the left

## Left to the builder

- Whether the projection for goals reuses `project()` or calls the engine directly, as long as
  the same account's payoff or balance dates match what `GET /api/projections` gives
- Wording of lateness (days, weeks, months), card layout, phone layout
- Sample goals in `src/lib/demo/finance.ts` (fictional)
