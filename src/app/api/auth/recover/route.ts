import { recoverSchema } from "@/lib/auth/validators";
import { recoverWithCode } from "@/lib/auth/server/recovery";
import { failed, guard, json, notDone, parseBody } from "@/lib/auth/server/respond";

export async function POST(request: Request) {
  try {
    const guarded = await guard(request, { body: true });
    if (guarded instanceof Response) return guarded;
    const body = await parseBody(request, recoverSchema);
    if (body instanceof Response) return body;
    const result = await recoverWithCode(request, body.data, new Date());
    if (result.kind !== "ok") return notDone(result);
    return json({ codes: result.codes });
  } catch (error) {
    return failed(error);
  }
}
