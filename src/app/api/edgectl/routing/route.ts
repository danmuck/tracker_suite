import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward } from "@/lib/edgectl/server/respond";
import { routesSchema } from "@/lib/edgectl/validators";

// Mirage probes every Ghost for this: polled sparingly.
export async function GET(request: Request) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  return forward(() => mirageRequest("GET", ["routing"], { schema: routesSchema, timeoutMs: 15_000 }));
}
