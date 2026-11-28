import { signInSchema } from "@/lib/auth/validators";
import { credentialsRefused, failed, guard, json, parseBody, throttled } from "@/lib/auth/server/respond";
import { signIn } from "@/lib/auth/server/sign-in";

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { body: true });
    if (guarded instanceof Response) return guarded;
    const body = await parseBody(request, signInSchema);
    if (body instanceof Response) return body;
    const result = await signIn(request, body.data, new Date(), guarded.session);
    if (result.kind === "throttled") return throttled(result.retryAfterSeconds);
    if (result.kind === "refused") return credentialsRefused();
    return json({ user: result.user }, 200, { "Set-Cookie": result.cookie });
  } catch (error) {
    return failed(error);
  }
}
