// Invites: an admin creates one for an email and a name; the invited person accepts it with a
// password, becomes a member, gets recovery codes and is signed in.
import AuthToken from "@/models/auth/AuthToken";
import AuthUser from "@/models/auth/AuthUser";
import { passwordProblem } from "../password-rules";
import {
  INVALID_LINK,
  INVITE_MS,
  NOT_FOUND,
  inviteProblem,
  isObjectId,
  refuse,
  weakPassword,
  type Outcome,
} from "./account-rules";
import { recordEvent } from "./events";
import type { Session, SessionUser } from "./guard-rules";
import { hashPassword } from "./password";
import { newCodeSet } from "./recovery";
import { endSession, startSession } from "./sessions";
import { refundWhenBusy, settleSuccess, takeAttempt, throttleKeys } from "./throttle";
import { hashToken, newToken } from "./tokens";

export type InviteSummary = { id: string; email: string; name: string; createdAt: Date; expiresAt: Date };

function pendingFilter(now: Date) {
  return { kind: "invite" as const, usedAt: { $exists: false }, expiresAt: { $gt: now } };
}

/** An invite (72 hours, single use). The token is returned here and never again. */
export async function createInvite(
  request: Request,
  admin: SessionUser,
  input: { email: string; name: string },
  now: Date,
): Promise<Outcome<{ token: string; invite: InviteSummary }>> {
  const [existingUser, pendingInvite] = await Promise.all([
    AuthUser.exists({ email: input.email }),
    AuthToken.exists({ ...pendingFilter(now), email: input.email }),
  ]);
  const problem = inviteProblem(existingUser, pendingInvite);
  if (problem) return refuse(problem);

  const { token, hash } = newToken();
  const created = await AuthToken.create({
    kind: "invite",
    tokenHash: hash,
    email: input.email,
    name: input.name,
    createdBy: admin.id,
    expiresAt: new Date(now.getTime() + INVITE_MS),
  });
  await recordEvent("invite_created", request, { userId: admin.id, email: input.email });
  return {
    kind: "ok",
    token,
    invite: {
      id: String(created._id),
      email: created.email ?? input.email,
      name: created.name ?? input.name,
      createdAt: created.createdAt,
      expiresAt: created.expiresAt,
    },
  };
}

/** Unused, unexpired invites, newest first. Never a token or its hash. */
export async function listInvites(now: Date): Promise<InviteSummary[]> {
  const invites = await AuthToken.find(pendingFilter(now))
    .select("email name createdAt expiresAt")
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  return invites.map((i) => ({
    id: String(i._id),
    email: i.email ?? "",
    name: i.name ?? "",
    createdAt: i.createdAt,
    expiresAt: i.expiresAt,
  }));
}

/** Deletes an unused invite; anything else (used, a reset link, unknown) is not found. */
export async function deleteInvite(request: Request, admin: SessionUser, id: string): Promise<Outcome> {
  if (!isObjectId(id)) return refuse(NOT_FOUND);
  const invite = await AuthToken.findOneAndDelete({ _id: id, kind: "invite", usedAt: { $exists: false } }).lean();
  if (!invite) return refuse(NOT_FOUND);
  await recordEvent("invite_deleted", request, { userId: admin.id, email: invite.email });
  return { kind: "ok" };
}

/**
 * Invite token + a password. An unknown token is refused before any Argon2 work (a token is 256
 * random bits, so timing reveals nothing useful, and anonymous requests must not tie up the hash
 * gate). For a pending invite: password rules, then the hash, then the one conditional claim, then
 * the member is created with new recovery codes and signed in. `previous` is a session already on
 * the request, ended first.
 */
export async function acceptInvite(
  request: Request,
  input: { token: string; password: string },
  now: Date,
  previous: Session | null = null,
): Promise<Outcome<{ user: SessionUser; codes: string[]; cookie: string }>> {
  const taken = await takeAttempt(throttleKeys(request), now);
  if (!taken.allowed) return { kind: "throttled", retryAfterSeconds: taken.retryAfterSeconds };
  const { attempt } = taken;

  const invalid = async (email?: string) => {
    await recordEvent("invite_failed", request, { email });
    return refuse(INVALID_LINK);
  };
  const tokenHash = hashToken(input.token);
  if (!tokenHash) return invalid();
  const valid = { ...pendingFilter(now), tokenHash };

  // Read (not claimed) to refuse an unknown token without hashing and to check the password against the invited email.
  const pending = await AuthToken.findOne(valid).lean();
  if (!pending?.email || !pending.name) return invalid();
  const problem = passwordProblem(input.password, { email: pending.email });
  if (problem) return refuse(weakPassword(problem));

  const passwordHash = await refundWhenBusy(attempt, () => hashPassword(input.password));
  const claimed = await AuthToken.findOneAndUpdate(valid, { $set: { usedAt: now } }).lean();
  if (!claimed?.email || !claimed.name) return invalid(pending.email);

  const { codes, stored } = newCodeSet();
  let userId: string;
  try {
    const user = await AuthUser.create({
      email: claimed.email,
      name: claimed.name,
      passwordHash,
      role: "member",
      passwordChangedAt: now,
      recoveryCodes: stored,
    });
    userId = String(user._id);
  } catch (error) {
    // Another invite for this email was accepted first: this one is spent and no account is made.
    if ((error as { code?: number }).code === 11000) return invalid(claimed.email);
    // Anything else: give the invite back so the link can be tried again, then fail.
    await AuthToken.updateOne({ _id: claimed._id, usedAt: now }, { $unset: { usedAt: "" } }).catch(() => undefined);
    throw error;
  }

  await settleSuccess(attempt);
  if (previous) await endSession(previous.id, previous.user.id);
  const { cookie } = await startSession(userId, request, now);
  await recordEvent("invite_accepted", request, { userId, email: claimed.email });
  return {
    kind: "ok",
    cookie,
    codes,
    user: { id: userId, email: claimed.email, name: claimed.name, role: "member" },
  };
}
