"use client";

import { useState } from "react";
import { useSWRConfig } from "swr";
import { CircleAlert, Plus, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/empty-state";
import { LoadingState } from "@/components/loading-state";
import { PageHeader } from "@/components/page-header";
import { GoalCard } from "@/components/finance/goals/goal-card";
import { GoalDialog } from "@/components/finance/goals/goal-dialog";
import { useAccounts } from "@/hooks/finance/use-accounts";
import { useGoals } from "@/hooks/finance/use-goals";
import { localTodayStr } from "@/lib/finance/dates";
import type { GoalWithStatus } from "@/types/finance/goal";

/** What the dialog is open for: a new goal, or an existing one */
type Editing = { goal?: GoalWithStatus } | null;

export default function FinanceGoalsPage() {
  const today = localTodayStr();
  const { goals, isLoading, isError } = useGoals();
  const { accounts } = useAccounts();
  const [editing, setEditing] = useState<Editing>(null);
  const { mutate } = useSWRConfig();

  const taken = new Set(goals.map((g) => g.accountId));
  const free = accounts.filter((a) => !a.isArchived && !taken.has(a._id));
  // Open goals first, in the order the server gave (by name); reached ones after
  const ordered = [...goals.filter((g) => !g.status.reached), ...goals.filter((g) => g.status.reached)];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Goals" description="A target for an account, and when your schedule gets you there" />
        {goals.length > 0 && (
          <Button onClick={() => setEditing({})} disabled={free.length === 0}>
            <Plus className="h-4 w-4" /> Add goal
          </Button>
        )}
      </div>

      {isError && (
        <p className="flex items-center gap-2 text-sm text-destructive">
          <CircleAlert className="h-4 w-4" /> Could not load your goals.
        </p>
      )}

      {isLoading ? (
        <LoadingState variant="cards" />
      ) : goals.length === 0 ? (
        !isError && (
          <EmptyState
            icon={Target}
            title="No goals yet"
            description="Set a savings target for a bank account, or a payoff goal for a card or loan, and see when you will reach it."
            action={free.length > 0 ? { label: "Add goal", onClick: () => setEditing({}) } : undefined}
          />
        )
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {ordered.map((goal) => (
              <GoalCard key={goal._id} goal={goal} onEdit={() => setEditing({ goal })} />
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Dates follow your scheduled transactions, as on Projections. Interest earned on savings is not included. Progress
            moves when an account&apos;s balance changes.
          </p>
        </>
      )}

      {editing && (
        <GoalDialog
          goal={editing.goal}
          accounts={free}
          today={today}
          onClose={() => setEditing(null)}
          onSaved={() => void mutate(() => true)}
        />
      )}
    </div>
  );
}
