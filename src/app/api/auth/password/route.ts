import { passwordChangeSchema } from "@/lib/auth/validators";
import { changePassword } from "@/lib/auth/server/accounts";
import { failed, guard, json, notDone, parseBody } from "@/lib/auth/server/respond";

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { session: true, recent: true, body: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    const body = await parseBody(request, passwordChangeSchema);
    if (body instanceof Response) return body;
    const result = await changePassword(request, session, body.data, new Date());
    if (result.kind !== "ok") return notDone(result);
    return json({ codes: result.codes }, 200, { "Set-Cookie": result.cookie });
  } catch (error) {
    return failed(error);
  }
}
