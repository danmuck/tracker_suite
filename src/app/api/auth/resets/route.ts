import { resetCreateSchema } from "@/lib/auth/validators";
import { createReset } from "@/lib/auth/server/recovery";
import { failed, guard, json, notDone, parseBody } from "@/lib/auth/server/respond";

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { admin: true, recent: true, body: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    const body = await parseBody(request, resetCreateSchema);
    if (body instanceof Response) return body;
    const result = await createReset(request, session.user, body.data.userId, new Date());
    if (result.kind !== "ok") return notDone(result);
    return json({ token: result.token, expiresAt: result.expiresAt }, 201);
  } catch (error) {
    return failed(error);
  }
}
