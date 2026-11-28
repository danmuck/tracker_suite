import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward, invalid } from "@/lib/edgectl/server/respond";
import { dependencyProposalSchema, pathId } from "@/lib/edgectl/validators";

export async function GET(request: Request, ctx: { params: Promise<{ proposalId: string }> }) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  const id = pathId.safeParse((await ctx.params).proposalId);
  if (!id.success) return invalid(id.error);
  return forward(() => mirageRequest("GET", ["dependencies", "proposals", id.data], { schema: dependencyProposalSchema }));
}
