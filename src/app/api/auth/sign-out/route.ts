import { clearSessionCookie } from "@/lib/auth/server/cookie";
import { recordEvent } from "@/lib/auth/server/events";
import { failed, guard, json } from "@/lib/auth/server/respond";
import { endSession } from "@/lib/auth/server/sessions";

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { session: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    await endSession(session.id, session.user.id);
    await recordEvent("sign_out", request, { userId: session.user.id, email: session.user.email });
    return json({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
  } catch (error) {
    return failed(error);
  }
}
