import { failed, guard, json } from "@/lib/auth/server/respond";

export async function GET(request: Request) {
  try {
    const guarded = await guard(request, {});
    if (guarded instanceof Response) return guarded;
    return json({ user: guarded.session?.user ?? null });
  } catch (error) {
    return failed(error);
  }
}
