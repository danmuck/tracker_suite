import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward } from "@/lib/edgectl/server/respond";
import { ghostSeedCatalogsSchema } from "@/lib/edgectl/validators";

export async function GET(request: Request) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  return forward(() => mirageRequest("GET", ["seeds"], { schema: ghostSeedCatalogsSchema, timeoutMs: 15_000 }));
}
