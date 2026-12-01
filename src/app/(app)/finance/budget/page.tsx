"use client";

import { Suspense } from "react";
import { CalendarDays, CalendarRange, Repeat } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LoadingState } from "@/components/loading-state";
import { PageHeader } from "@/components/page-header";
import { MonthlySection } from "@/components/finance/budget/monthly-section";
import { RecurringSection } from "@/components/finance/budget/recurring-section";
import { WeeklySection } from "@/components/finance/budget/weekly-section";
import { useQueryParam } from "@/hooks/use-query-param";

export default function FinanceBudgetPage() {
  return (
    <Suspense fallback={<LoadingState variant="cards" />}>
      <BudgetContent />
    </Suspense>
  );
}

const VIEWS = [
  { id: "weekly", label: "Weekly", icon: CalendarRange, description: "Limits on your one-off spending, week by week" },
  { id: "recurring", label: "Recurring", icon: Repeat, description: "Your pay, bills and transfers in one place, with their amounts over time" },
  { id: "monthly", label: "Monthly", icon: CalendarDays, description: "A monthly spending target for each category, against what you spent" },
] as const;
type View = (typeof VIEWS)[number]["id"];

function BudgetContent() {
  // The section is kept in the address, so a link or a reload lands on the same one
  const [viewParam, setViewParam] = useQueryParam("view");
  const view: View = VIEWS.find((v) => v.id === viewParam)?.id ?? "weekly";
  const current = VIEWS.find((v) => v.id === view)!;

  return (
    <div className="space-y-6">
      <PageHeader title="Budget" description={current.description} />

      {/* Weekly is the default, so it needs no parameter */}
      <Tabs value={view} onValueChange={(next) => setViewParam(next === "weekly" ? null : next)} className="gap-6">
        <TabsList>
          {VIEWS.map(({ id, label, icon: Icon }) => (
            <TabsTrigger key={id} value={id} className="px-3">
              <Icon /> {label}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="weekly">
          <WeeklySection />
        </TabsContent>
        <TabsContent value="recurring">
          <RecurringSection />
        </TabsContent>
        <TabsContent value="monthly">
          <MonthlySection />
        </TabsContent>
      </Tabs>
    </div>
  );
}
