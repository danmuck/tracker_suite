import { serve } from "@/lib/data/serve";

export const GET = serve("GET", "/api/accounts/:accountId/delete-preview");
