import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Previous and next arrows around a calendar year */
export function YearNav({ year, onChange }: { year: number; onChange: (year: number) => void }) {
  return (
    <div className="flex items-center justify-center gap-2">
      <Button variant="outline" size="icon" onClick={() => onChange(year - 1)} aria-label="Previous year">
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="min-w-20 text-center text-lg font-semibold tabular-nums">{year}</span>
      <Button variant="outline" size="icon" onClick={() => onChange(year + 1)} aria-label="Next year">
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  );
}
