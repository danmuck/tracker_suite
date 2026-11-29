import { serve } from "@/lib/data/serve";

export const PUT = serve("PUT", "/api/goals/:goalId");
export const DELETE = serve("DELETE", "/api/goals/:goalId");
