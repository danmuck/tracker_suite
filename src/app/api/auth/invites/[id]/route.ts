import { deleteInvite } from "@/lib/auth/server/invites";
import { failed, guard, json, notDone } from "@/lib/auth/server/respond";

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const guarded = await guard(request, { admin: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    const result = await deleteInvite(request, session.user, (await ctx.params).id);
    if (result.kind !== "ok") return notDone(result);
    return json({ ok: true });
  } catch (error) {
    return failed(error);
  }
}
