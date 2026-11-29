import { inviteAcceptSchema } from "@/lib/auth/validators";
import { acceptInvite } from "@/lib/auth/server/invites";
import { failed, guard, json, notDone, parseBody } from "@/lib/auth/server/respond";

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { body: true });
    if (guarded instanceof Response) return guarded;
    const body = await parseBody(request, inviteAcceptSchema);
    if (body instanceof Response) return body;
    const result = await acceptInvite(request, body.data, new Date(), guarded.session);
    if (result.kind !== "ok") return notDone(result);
    return json({ user: result.user, codes: result.codes }, 201, { "Set-Cookie": result.cookie });
  } catch (error) {
    return failed(error);
  }
}
