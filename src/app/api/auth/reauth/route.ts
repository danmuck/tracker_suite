import { reauthSchema } from "@/lib/auth/validators";
import { credentialsRefused, failed, guard, json, parseBody, throttled } from "@/lib/auth/server/respond";
import { reauth } from "@/lib/auth/server/sign-in";

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { session: true, body: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    const body = await parseBody(request, reauthSchema);
    if (body instanceof Response) return body;
    const result = await reauth(request, session, body.data.password, new Date());
    if (result.kind === "throttled") return throttled(result.retryAfterSeconds);
    if (result.kind === "refused") return credentialsRefused();
    return json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
