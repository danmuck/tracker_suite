// The signed-in person's own account: password, recovery codes and sessions.
import AuthSession from "@/models/auth/AuthSession";
import AuthToken from "@/models/auth/AuthToken";
import AuthUser from "@/models/auth/AuthUser";
import { passwordProblem } from "../password-rules";
import { NOT_FOUND, SIGN_IN_REQUIRED, refuse, weakPassword, type Outcome } from "./account-rules";
import { recordEvent } from "./events";
import type { Session } from "./guard-rules";
import { dummyHash, hashPassword, verifyPassword } from "./password";
import { newCodeSet } from "./recovery";
import { sessionState } from "./session-rules";
import { endOtherSessions, endSession, startSession } from "./sessions";
import { reauthKeys, refundWhenBusy, settleSuccess, takeAttempt } from "./throttle";

const WRONG_PASSWORD = { status: 400 as const, error: "Current password is incorrect" };

/**
 * Verifies the current password (throttled like reauth), sets the new one and a new set of recovery
 * codes (returned, shown once), cancels unused reset links, ends every other session and replaces
 * this one with a new token: the returned cookie must be sent. Whoever knew the old password keeps
 * no way back in: not a session, not a code, not a link.
 */
export async function changePassword(
  request: Request,
  session: Session,
  input: { currentPassword: string; password: string },
  now: Date,
): Promise<Outcome<{ cookie: string; codes: string[] }>> {
  const problem = passwordProblem(input.password, { email: session.user.email });
  if (problem) return refuse(weakPassword(problem));

  const userId = session.user.id;
  const taken = await takeAttempt(reauthKeys(request, userId), now);
  if (!taken.allowed) return { kind: "throttled", retryAfterSeconds: taken.retryAfterSeconds };
  const { attempt } = taken;

  return refundWhenBusy(attempt, async () => {
    const user = await AuthUser.findById(userId).select("+passwordHash");
    const matched = await verifyPassword(user?.passwordHash ?? (await dummyHash()), input.currentPassword);
    if (!user || !matched || user.disabledAt) {
      await recordEvent("password_change_failed", request, { userId, email: session.user.email });
      return refuse(WRONG_PASSWORD);
    }

    // Hashed before the attempt is settled: a full hash gate gives the attempt back.
    const passwordHash = await hashPassword(input.password);
    await settleSuccess(attempt);
    const { codes, stored } = newCodeSet();
    // Only over the hash just verified: a password changed meanwhile is not silently overwritten.
    const written = await AuthUser.updateOne(
      { _id: userId, passwordHash: user.passwordHash },
      { $set: { passwordHash, passwordChangedAt: now, recoveryCodes: stored } },
    );
    if (written.matchedCount !== 1) {
      await recordEvent("password_change_failed", request, { userId, email: session.user.email });
      return refuse(WRONG_PASSWORD);
    }

    await AuthToken.deleteMany({ kind: "reset", userId, usedAt: { $exists: false } });
    await endOtherSessions(userId, session.id);
    await endSession(session.id, userId);
    await recordEvent("password_changed", request, { userId, email: session.user.email });
    const { cookie } = await startSession(userId, request, now);
    return { kind: "ok" as const, cookie, codes };
  });
}

/**
 * Replaces every recovery code with a new set, shown once. Only while the password is the one this
 * session began with: a request that passed the guard before a password change must not overwrite
 * the codes that change wrote (and hand a valid set to whoever knew the old password).
 */
export async function regenerateCodes(request: Request, session: Session): Promise<Outcome<{ codes: string[] }>> {
  const { codes, stored } = newCodeSet();
  const written = await AuthUser.updateOne(
    {
      _id: session.user.id,
      $or: [{ passwordChangedAt: { $exists: false } }, { passwordChangedAt: { $lte: session.createdAt } }],
    },
    { $set: { recoveryCodes: stored } },
  );
  if (written.matchedCount !== 1) return refuse(SIGN_IN_REQUIRED);
  await recordEvent("recovery_codes_regenerated", request, { userId: session.user.id, email: session.user.email });
  return { kind: "ok", codes };
}

export type SessionSummary = {
  id: string;
  createdAt: Date;
  lastUsedAt: Date;
  userAgent?: string;
  address?: string;
  current: boolean;
};

/** The person's live sessions, most recently used first; `current` marks the one making the request. */
export async function listSessions(session: Session, now: Date): Promise<SessionSummary[]> {
  const stored = await AuthSession.find({ userId: session.user.id })
    .select("createdAt lastUsedAt expiresAt userAgent address")
    .sort({ lastUsedAt: -1, _id: -1 })
    .lean();
  return stored
    .filter((s) => sessionState(s, now) === "ok")
    .map((s) => ({
      id: String(s._id),
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      userAgent: s.userAgent ?? undefined,
      address: s.address ?? undefined,
      current: String(s._id) === session.id,
    }));
}

/** Ends one of the caller's own sessions; any other id is not found. `current` says it was this one. */
export async function endOwnSession(
  request: Request,
  session: Session,
  id: string,
): Promise<Outcome<{ current: boolean }>> {
  if (!(await endSession(id, session.user.id))) return refuse(NOT_FOUND);
  await recordEvent("session_ended", request, { userId: session.user.id, email: session.user.email });
  return { kind: "ok", current: id === session.id };
}
