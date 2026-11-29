// The sign-in and reauth sequences. Routes call these and only translate the result to a response.
import AuthUser from "@/models/auth/AuthUser";
import { recordEvent } from "./events";
import type { Session, SessionUser } from "./guard-rules";
import { dummyHash, hashPassword, needsRehash, verifyPassword } from "./password";
import { endSession, markRecent, startSession } from "./sessions";
import { reauthKeys, refundWhenBusy, settleSuccess, takeAttempt, throttleKeys } from "./throttle";

// Computed as this module loads, so the first unknown-email sign-in also does one Argon2 operation
// (verify) rather than two (the dummy hash, then verify). A failure here is ignored: the first
// sign-in that needs it computes it again.
void dummyHash().catch(() => undefined);

export type SignInResult =
  | { kind: "throttled"; retryAfterSeconds: number }
  | { kind: "refused" }
  | { kind: "ok"; user: SessionUser; cookie: string };

/** Replaces a weaker stored hash after a verified sign-in. Best effort: the sign-in stands without it. */
async function rehash(userId: string, oldHash: string, password: string): Promise<void> {
  try {
    const next = await hashPassword(password);
    await AuthUser.updateOne({ _id: userId, passwordHash: oldHash }, { $set: { passwordHash: next } });
  } catch {
    console.error("password rehash failed");
  }
}

/**
 * Throttle, then exactly one Argon2 verify (against dummyHash() for an unknown email), whatever the
 * account's state: unknown, wrong password and disabled all end in the same `refused`.
 * `previous` is the session already on the request, ended before the new one starts.
 */
export async function signIn(
  request: Request,
  input: { email: string; password: string },
  now: Date,
  previous: Session | null = null,
): Promise<SignInResult> {
  const taken = await takeAttempt(throttleKeys(request, input.email), now);
  if (!taken.allowed) return { kind: "throttled", retryAfterSeconds: taken.retryAfterSeconds };
  const { attempt } = taken;

  const user = await AuthUser.findOne({ email: input.email }).select("+passwordHash");
  const matched = await refundWhenBusy(attempt, async () =>
    verifyPassword(user?.passwordHash ?? (await dummyHash()), input.password),
  );
  if (!user || !matched || user.disabledAt) {
    await recordEvent("sign_in_failed", request, { email: input.email });
    return { kind: "refused" };
  }

  await settleSuccess(attempt);
  if (needsRehash(user.passwordHash)) await rehash(String(user._id), user.passwordHash, input.password);
  if (previous) await endSession(previous.id, previous.user.id);
  const { cookie } = await startSession(String(user._id), request, now);
  await recordEvent("sign_in", request, { userId: String(user._id), email: user.email });
  return {
    kind: "ok",
    cookie,
    user: { id: String(user._id), email: user.email, name: user.name, role: user.role },
  };
}

export type ReauthResult = { kind: "throttled"; retryAfterSeconds: number } | { kind: "refused" } | { kind: "ok" };

/**
 * Verifies the signed-in person's password and marks the session as recently signed in. Throttled
 * on the person's own reauth key (see reauthKeys), not the sign-in key.
 */
export async function reauth(request: Request, session: Session, password: string, now: Date): Promise<ReauthResult> {
  const taken = await takeAttempt(reauthKeys(request, session.user.id), now);
  if (!taken.allowed) return { kind: "throttled", retryAfterSeconds: taken.retryAfterSeconds };
  const { attempt } = taken;

  const user = await AuthUser.findById(session.user.id).select("+passwordHash");
  const matched = await refundWhenBusy(attempt, async () =>
    verifyPassword(user?.passwordHash ?? (await dummyHash()), password),
  );
  if (!user || !matched || user.disabledAt) {
    await recordEvent("reauth_failed", request, { userId: session.user.id, email: session.user.email });
    return { kind: "refused" };
  }

  await settleSuccess(attempt);
  if (!(await markRecent(session.id, session.user.id, now))) return { kind: "refused" };
  return { kind: "ok" };
}
