// Pure refusal rules and limits behind the account operations, kept free of the database.

export const INVITE_MS = 72 * 60 * 60 * 1000;
export const RESET_MS = 60 * 60 * 1000;

/** An expected refusal: the status and message the route sends. */
export type Refusal = { status: 400 | 401 | 404 | 409; error: string };

/** What an account operation returns: its result, a throttle refusal, or an expected refusal. */
export type Outcome<T extends object = object> =
  | ({ kind: "ok" } & T)
  | { kind: "throttled"; retryAfterSeconds: number }
  | ({ kind: "refused" } & Refusal);

export const INVALID_LINK: Refusal = { status: 400, error: "This link is not valid or has expired" };
export const CODE_MISMATCH: Refusal = { status: 400, error: "That email and code do not match" };
export const NOT_FOUND: Refusal = { status: 404, error: "Not found" };
/** The session is no longer good for this (its password changed after it began): as if signed out. */
export const SIGN_IN_REQUIRED: Refusal = { status: 401, error: "Sign in required" };

export function refuse(refusal: Refusal): { kind: "refused" } & Refusal {
  return { kind: "refused", ...refusal };
}

/** A password problem (see passwordProblem) as a 400 refusal. */
export function weakPassword(problem: string): Refusal {
  return { status: 400, error: problem };
}

// Lowercase only: stored references (AuthSession.userId, AuthToken.userId) are String(_id), which is lowercase.
const OBJECT_ID = /^[0-9a-f]{24}$/;

/** Whether an id from the client is a stored id in its canonical form; anything else is answered 404 without a query. */
export function isObjectId(id: string): boolean {
  return OBJECT_ID.test(id);
}

/** An email may be invited only when it has neither an account nor an unused, unexpired invite. */
export function inviteProblem(existingUser: unknown, pendingInvite: unknown): Refusal | null {
  if (existingUser || pendingInvite) {
    return { status: 409, error: "That email already has an account or an invite" };
  }
  return null;
}

/** Whether `admin` may disable `target`, given how many admins are enabled right now. */
export function disableProblem(
  target: { id: string; role: "admin" | "member"; disabledAt?: Date | null },
  admin: { id: string },
  enabledAdminCount: number,
): Refusal | null {
  if (target.id === admin.id) return { status: 400, error: "You cannot disable your own account" };
  if (target.role === "admin" && !target.disabledAt && enabledAdminCount <= 1) {
    return { status: 400, error: "At least one admin must stay enabled" };
  }
  return null;
}
