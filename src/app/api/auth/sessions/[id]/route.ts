import { endOwnSession } from "@/lib/auth/server/accounts";
import { clearSessionCookie } from "@/lib/auth/server/cookie";
import { failed, guard, json, notDone } from "@/lib/auth/server/respond";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const guarded = await guard(request, { session: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    const result = await endOwnSession(request, session, (await ctx.params).id);
    if (result.kind !== "ok") return notDone(result);
    // Ending the session making this request signs this browser out.
    return json({ ok: true }, 200, result.current ? { "Set-Cookie": clearSessionCookie() } : undefined);
  } catch (error) {
    return failed(error);
  }
}
