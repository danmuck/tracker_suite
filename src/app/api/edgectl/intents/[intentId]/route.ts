import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward, invalid } from "@/lib/edgectl/server/respond";
import { intentSnapshotSchema, pathId } from "@/lib/edgectl/validators";

export async function GET(request: Request, ctx: { params: Promise<{ intentId: string }> }) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  const intentId = pathId.safeParse((await ctx.params).intentId);
  if (!intentId.success) return invalid(intentId.error);
  return forward(() => mirageRequest("GET", ["intents", intentId.data], { schema: intentSnapshotSchema }));
}
