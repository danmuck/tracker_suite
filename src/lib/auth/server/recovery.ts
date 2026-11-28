// Getting back into an account: with a recovery code, or with a reset link an admin created.
// Each ends every session of the person; they then sign in with the new password.
import AuthToken from "@/models/auth/AuthToken";
import AuthUser from "@/models/auth/AuthUser";
import { passwordProblem } from "../password-rules";
import {
  CODE_MISMATCH,
  INVALID_LINK,
  NOT_FOUND,
  RESET_MS,
  isObjectId,
  refuse,
  weakPassword,
  type Outcome,
} from "./account-rules";
import { recordEvent } from "./events";
import type { SessionUser } from "./guard-rules";
import { hashPassword } from "./password";
import { generateRecoveryCodes, hashRecoveryCode } from "./recovery-codes";
import { endOtherSessions } from "./sessions";
import { refundWhenBusy, settleSuccess, takeAttempt, throttleKeys } from "./throttle";
import { hashToken, newToken } from "./tokens";

/** A new set of recovery codes: the codes to show once, and what is stored for them. */
export function newCodeSet(): { codes: string[]; stored: { hash: string }[] } {
  const { codes, hashes } = generateRecoveryCodes();
  return { codes, stored: hashes.map((hash) => ({ hash })) };
}

/**
 * Email + one unused recovery code + a new password. The new hash is computed before the one
 * conditional update that both spends the code and replaces the whole code set, so a code works
 * once; an unknown email or a malformed code still spends that hash. Unused reset links of the
 * person are cancelled.
 */
export async function recoverWithCode(
  request: Request,
  input: { email: string; code: string; password: string },
  now: Date,
): Promise<Outcome<{ codes: string[] }>> {
  const problem = passwordProblem(input.password, { email: input.email });
  if (problem) return refuse(weakPassword(problem));

  const taken = await takeAttempt(throttleKeys(request, input.email), now);
  if (!taken.allowed) return { kind: "throttled", retryAfterSeconds: taken.retryAfterSeconds };
  const { attempt } = taken;

  const passwordHash = await refundWhenBusy(attempt, () => hashPassword(input.password));
  const codeHash = hashRecoveryCode(input.code);
  const { codes, stored } = newCodeSet();
  const user = codeHash
    ? await AuthUser.findOneAndUpdate(
        {
          email: input.email,
          disabledAt: { $exists: false },
          recoveryCodes: { $elemMatch: { hash: codeHash, usedAt: { $exists: false } } },
        },
        { $set: { passwordHash, passwordChangedAt: now, recoveryCodes: stored } },
      ).lean()
    : null;
  if (!user) {
    await recordEvent("recovery_failed", request, { email: input.email });
    return refuse(CODE_MISMATCH);
  }

  const userId = String(user._id);
  await endOtherSessions(userId, null);
  await cancelResetLinks(userId);
  await settleSuccess(attempt);
  await recordEvent("recovery", request, { userId, email: user.email });
  return { kind: "ok", codes };
}

/** Cancels every unused reset link of the person (userId is String(_id)). */
async function cancelResetLinks(userId: string): Promise<void> {
  await AuthToken.deleteMany({ kind: "reset", userId, usedAt: { $exists: false } });
}

/** A reset link for a person (1 hour, single use). Their earlier unused reset links are cancelled. */
export async function createReset(
  request: Request,
  admin: SessionUser,
  userId: string,
  now: Date,
): Promise<Outcome<{ token: string; expiresAt: Date }>> {
  if (!isObjectId(userId)) return refuse(NOT_FOUND);
  const user = await AuthUser.findById(userId).lean();
  if (!user) return refuse(NOT_FOUND);
  if (user.disabledAt) return refuse({ status: 400, error: "Enable this person before creating a reset link" });

  const targetId = String(user._id);
  await cancelResetLinks(targetId);
  const { token, hash } = newToken();
  const expiresAt = new Date(now.getTime() + RESET_MS);
  await AuthToken.create({ kind: "reset", tokenHash: hash, userId: targetId, email: user.email, createdBy: admin.id, expiresAt });
  await recordEvent("reset_created", request, { userId: admin.id, email: user.email });
  return { kind: "ok", token, expiresAt };
}

/**
 * Reset token + a new password. An unknown token is refused before any Argon2 work (see
 * acceptInvite). For a pending link: password rules, the hash, the one conditional claim, then the
 * password and the whole code set are replaced.
 */
export async function redeemReset(
  request: Request,
  input: { token: string; password: string },
  now: Date,
): Promise<Outcome<{ codes: string[] }>> {
  const taken = await takeAttempt(throttleKeys(request), now);
  if (!taken.allowed) return { kind: "throttled", retryAfterSeconds: taken.retryAfterSeconds };
  const { attempt } = taken;

  const invalid = async (details: { userId?: string; email?: string } = {}) => {
    await recordEvent("reset_failed", request, details);
    return refuse(INVALID_LINK);
  };
  const tokenHash = hashToken(input.token);
  if (!tokenHash) return invalid();
  const valid = { tokenHash, kind: "reset" as const, usedAt: { $exists: false }, expiresAt: { $gt: now } };

  // Read (not claimed) to refuse an unknown token without hashing and to check the password against the person's email.
  const pending = await AuthToken.findOne(valid).lean();
  if (!pending?.userId || !isObjectId(pending.userId)) return invalid();
  const subject = { userId: pending.userId, email: pending.email };
  const problem = passwordProblem(input.password, { email: pending.email });
  if (problem) return refuse(weakPassword(problem));

  const passwordHash = await refundWhenBusy(attempt, () => hashPassword(input.password));
  const claimed = await AuthToken.findOneAndUpdate(valid, { $set: { usedAt: now } }).lean();
  if (!claimed?.userId) return invalid(subject);

  const { codes, stored } = newCodeSet();
  const user = await AuthUser.findOneAndUpdate(
    { _id: claimed.userId, disabledAt: { $exists: false } },
    { $set: { passwordHash, passwordChangedAt: now, recoveryCodes: stored } },
  ).lean();
  if (!user) return invalid(subject);

  const userId = String(user._id);
  await settleSuccess(attempt);
  await endOtherSessions(userId, null);
  await cancelResetLinks(userId);
  await recordEvent("reset_used", request, { userId, email: user.email });
  return { kind: "ok", codes };
}
