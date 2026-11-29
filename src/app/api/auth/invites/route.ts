import { inviteCreateSchema } from "@/lib/auth/validators";
import { createInvite, listInvites } from "@/lib/auth/server/invites";
import { failed, guard, json, notDone, parseBody } from "@/lib/auth/server/respond";

export async function GET(request: Request) {
  try {
    const guarded = await guard(request, { admin: true });
    if (guarded instanceof Response) return guarded;
    return json({ invites: await listInvites(new Date()) });
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { admin: true, recent: true, body: true });
    if (guarded instanceof Response) return guarded;
    const { session } = guarded;
    if (!session) return json({ error: "Sign in required" }, 401);
    const body = await parseBody(request, inviteCreateSchema);
    if (body instanceof Response) return body;
    const result = await createInvite(request, session.user, body.data, new Date());
    if (result.kind !== "ok") return notDone(result);
    return json({ token: result.token, invite: result.invite }, 201);
  } catch (error) {
    return failed(error);
  }
}
