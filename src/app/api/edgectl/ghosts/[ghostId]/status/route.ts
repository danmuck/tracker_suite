import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward, invalid } from "@/lib/edgectl/server/respond";
import { ghostStatusSchema, pathId } from "@/lib/edgectl/validators";

// Read through Mirage, which asks the Ghost: this app never calls a Ghost.
export async function GET(request: Request, ctx: { params: Promise<{ ghostId: string }> }) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  const ghostId = pathId.safeParse((await ctx.params).ghostId);
  if (!ghostId.success) return invalid(ghostId.error);
  return forward(() => mirageRequest("GET", ["ghosts", ghostId.data, "status"], { schema: ghostStatusSchema }));
}
