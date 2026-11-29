import { mirageRequest } from "@/lib/edgectl/server/client";
import { adminOnly, forward, invalid, readJson, refuseCrossSite } from "@/lib/edgectl/server/respond";
import { attachRequestSchema, ghostRouteRefSchema } from "@/lib/edgectl/validators";

// Not idempotent: never retried here.
export async function POST(request: Request) {
  const denied = await adminOnly(request);
  if (denied) return denied;
  const refused = refuseCrossSite(request, { body: true });
  if (refused) return refused;
  const body = attachRequestSchema.safeParse(await readJson(request));
  if (!body.success) return invalid(body.error);
  return forward(() =>
    mirageRequest("POST", ["ghosts", "attach"], { body: body.data, schema: ghostRouteRefSchema, timeoutMs: 30_000 }),
  );
}
