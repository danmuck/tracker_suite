import { disableUser } from "@/lib/auth/server/people";
import { failed, guard, json, notDone } from "@/lib/auth/server/respond";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const guarded = await guard(request, { admin: true, recent: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    const result = await disableUser(request, session.user, (await ctx.params).id, new Date());
    if (result.kind !== "ok") return notDone(result);
    return json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
