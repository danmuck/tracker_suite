import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward } from "@/lib/edgectl/server/respond";
import { ghostsSchema } from "@/lib/edgectl/validators";

export async function GET(request: Request) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  return forward(() => mirageRequest("GET", ["ghosts"], { schema: ghostsSchema, timeoutMs: 15_000 }));
}
