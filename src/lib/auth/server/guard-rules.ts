// The status mapping behind guard(), kept free of the database so it can be tested alone.
import { isRecent } from "./session-rules";

export type SessionUser = { id: string; email: string; name: string; role: "admin" | "member" };
/** `createdAt` is when the session began (writes that must not outlive a password change compare it). */
export type Session = { id: string; user: SessionUser; createdAt: Date; reauthAt?: Date };
export type Need = { session?: true; admin?: true; recent?: true; body?: boolean };

/** The refusal for a request that needs more than its session has, or null when it may go on. */
export function sessionProblem(
  session: Session | null,
  need: Need,
  now: Date,
): { status: 401 | 403; body: { error: string; code?: string } } | null {
  if (!need.session && !need.admin && !need.recent) return null;
  if (!session) return { status: 401, body: { error: "Sign in required" } };
  if (need.admin && session.user.role !== "admin") return { status: 403, body: { error: "Admins only" } };
  if (need.recent && !isRecent(session.reauthAt, now)) {
    return { status: 403, body: { error: "Confirm your password to continue", code: "reauth" } };
  }
  return null;
}
