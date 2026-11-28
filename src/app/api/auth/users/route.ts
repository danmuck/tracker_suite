import { listUsers } from "@/lib/auth/server/people";
import { failed, guard, json } from "@/lib/auth/server/respond";

export async function GET(request: Request) {
  try {
    const guarded = await guard(request, { admin: true });
    if (guarded instanceof Response) return guarded;
    return json({ users: await listUsers() });
  } catch (error) {
    return failed(error);
  }
}
