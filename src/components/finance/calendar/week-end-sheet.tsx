"use client";

import { format } from "date-fns";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { CurrencyDisplay } from "@/components/finance/currency-display";
import { accountTypeGroupLabels } from "@/lib/finance/account-utils";
import { accountBalanceGroups, groupsNetWorth } from "@/lib/finance/calendar";
import { parseDate } from "@/lib/finance/formatters";
import type { Account } from "@/types/finance/account";

interface WeekEndSheetProps {
  /** The week's Saturday, yyyy-MM-dd, or null when closed */
  date: string | null;
  /** Each account's balance at the end of that day (cents); undefined while it loads */
  balances: Record<string, number> | undefined;
  accounts: Account[];
  /** yyyy-MM-dd */
  today: string;
  onClose: () => void;
}

/** Side panel listing every account's balance at the end of a week's Saturday, by type, with totals */
export function WeekEndSheet({ date, balances, accounts, today, onClose }: WeekEndSheetProps) {
  const upcoming = date != null && date > today;
  const groups = balances ? accountBalanceGroups(balances, accounts) : [];

  return (
    <Sheet open={date != null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{date ? `Week ending ${format(parseDate(date), "EEEE, MMMM d, yyyy")}` : ""}</SheetTitle>
          <SheetDescription>
            {upcoming ? "Projected account balances at the end of the day" : "Account balances at the end of the day"}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4 px-4 pb-6">
          {!balances && <p className="text-sm text-muted-foreground">Balances for this day are not loaded yet.</p>}
          {balances && groups.length === 0 && <p className="text-sm text-muted-foreground">No accounts.</p>}

          {groups.map((group) => (
            <section key={group.type} className="space-y-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">{accountTypeGroupLabels[group.type]}</h3>
              <dl className="divide-y rounded-lg border text-sm">
                {group.rows.map(({ account, balance }) => (
                  <div key={account._id} className="flex items-baseline justify-between gap-3 px-3 py-2">
                    <dt className="min-w-0 truncate">{account.name}</dt>
                    <dd className="shrink-0 font-mono tabular-nums">
                      <CurrencyDisplay cents={balance} accountType={group.type} creditLimit={account.creditLimit} />
                    </dd>
                  </div>
                ))}
                {group.rows.length > 1 && (
                  <div className="flex items-baseline justify-between gap-3 bg-muted/40 px-3 py-2 font-medium">
                    <dt>Total</dt>
                    <dd className="shrink-0 font-mono tabular-nums">
                      <CurrencyDisplay cents={group.total} accountType={group.type} />
                    </dd>
                  </div>
                )}
              </dl>
            </section>
          ))}

          {groups.length > 0 && (
            <dl className="text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Net worth</dt>
                <dd className="font-mono tabular-nums">
                  <CurrencyDisplay cents={groupsNetWorth(groups)} colored />
                </dd>
              </div>
            </dl>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
