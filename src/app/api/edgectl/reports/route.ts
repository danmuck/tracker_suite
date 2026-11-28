import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward, invalid } from "@/lib/edgectl/server/respond";
import { reportLimitSchema, reportsSchema } from "@/lib/edgectl/validators";

export async function GET(request: Request) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  const raw = new URL(request.url).searchParams.get("limit");
  const limit = raw === null ? undefined : reportLimitSchema.safeParse(raw);
  if (limit && !limit.success) return invalid(limit.error);
  return forward(() => mirageRequest("GET", ["reports"], { query: { limit: limit?.data }, schema: reportsSchema }));
}
