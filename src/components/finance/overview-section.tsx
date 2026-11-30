"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useCollapsed } from "@/hooks/use-collapsed";
import { cn } from "@/lib/utils";

/**
 * A page's overview cards under a heading that collapses them. Each id
 * remembers its own state in this browser.
 */
export function OverviewSection({
  id,
  title = "Overview",
  className,
  children,
}: {
  id: string;
  title?: string;
  /** Layout of the cards inside, when there is more than one grid */
  className?: string;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useCollapsed(id);

  return (
    <Collapsible open={!collapsed} onOpenChange={(open) => setCollapsed(!open)}>
      <CollapsibleTrigger className="group flex w-full items-center gap-1.5 rounded-md py-1 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronDown className="h-4 w-4 transition-transform group-data-[state=closed]:-rotate-90" />
        {title}
      </CollapsibleTrigger>
      <CollapsibleContent className={cn("pt-2", className)}>{children}</CollapsibleContent>
    </Collapsible>
  );
}
