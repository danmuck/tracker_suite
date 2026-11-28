import { listSessions } from "@/lib/auth/server/accounts";
import { failed, guard, json } from "@/lib/auth/server/respond";

export async function GET(request: Request) {
  try {
    const guarded = await guard(request, { session: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    return json({ sessions: await listSessions(session, new Date()) });
  } catch (error) {
    return failed(error);
  }
}
