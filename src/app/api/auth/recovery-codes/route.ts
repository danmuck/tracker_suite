import { regenerateCodes } from "@/lib/auth/server/accounts";
import { failed, guard, json, notDone } from "@/lib/auth/server/respond";

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { session: true, recent: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    const result = await regenerateCodes(request, session);
    if (result.kind !== "ok") return notDone(result);
    return json({ codes: result.codes });
  } catch (error) {
    return failed(error);
  }
}
