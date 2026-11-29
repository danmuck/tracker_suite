"use client";

import { Suspense } from "react";
import { LoadingState } from "@/components/loading-state";
import { PageHeader } from "@/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BudgetSection } from "@/components/finance/reports/budget-section";
import { GoalsSection } from "@/components/finance/reports/goals-section";
import { NetWorthSection } from "@/components/finance/reports/net-worth-section";
import { SpendingSection } from "@/components/finance/reports/spending-section";
import { useTabParam } from "@/hooks/use-tab-param";

const SECTIONS = [
  { value: "net-worth", label: "Net worth" },
  { value: "spending", label: "Spending" },
  { value: "budget", label: "Budget" },
  { value: "goals", label: "Goals" },
] as const;

export default function FinanceReportsPage() {
  return (
    <Suspense fallback={<LoadingState variant="chart" />}>
      <ReportsContent />
    </Suspense>
  );
}

function ReportsContent() {
  const [tab, setTab] = useTabParam(SECTIONS.map((s) => s.value), "net-worth");
  return (
    <div className="space-y-6">
      <PageHeader title="Reports" description="Looking back: net worth, spending, budgets and goals over time" />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {SECTIONS.map((s) => (
            <TabsTrigger key={s.value} value={s.value}>{s.label}</TabsTrigger>
          ))}
        </TabsList>
        {/* Only the open section is mounted, so only its requests are made */}
        <TabsContent value="net-worth" className="mt-6"><NetWorthSection /></TabsContent>
        <TabsContent value="spending" className="mt-6"><SpendingSection /></TabsContent>
        <TabsContent value="budget" className="mt-6"><BudgetSection /></TabsContent>
        <TabsContent value="goals" className="mt-6"><GoalsSection /></TabsContent>
      </Tabs>
    </div>
  );
}
