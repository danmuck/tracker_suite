import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward } from "@/lib/edgectl/server/respond";
import { deployTargetsSchema } from "@/lib/edgectl/validators";

// The Ghosts Mirage is configured to deploy (its ghost_manifests). In Mirage's memory: no Ghost is probed.
export async function GET(request: Request) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  return forward(() => mirageRequest("GET", ["ghosts", "deploy-targets"], { schema: deployTargetsSchema }));
}
