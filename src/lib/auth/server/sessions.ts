// Sessions over AuthSession. The cookie holds a random token; only its SHA-256 hash is stored.
import AuthSession from "@/models/auth/AuthSession";
import AuthUser from "@/models/auth/AuthUser";
import { isObjectId } from "./account-rules";
import { clientAddress } from "./client-address";
import { readSessionCookie, serializeSessionCookie } from "./cookie";
import type { Session, SessionUser } from "./guard-rules";
import { cookieExpiry, nextExpiry, predatesPassword, sessionState, shouldTouch } from "./session-rules";
import { hashToken, newToken } from "./tokens";

export type { Session, SessionUser };

function userAgentOf(request: Request): string | undefined {
  const value = request.headers.get("user-agent");
  return value ? value.slice(0, 300) : undefined;
}

export async function startSession(userId: string, request: Request, now: Date): Promise<{ cookie: string }> {
  const { token, hash } = newToken();
  const expiresAt = nextExpiry(now, now);
  await AuthSession.create({
    tokenHash: hash,
    userId,
    lastUsedAt: now,
    reauthAt: now,
    expiresAt,
    userAgent: userAgentOf(request),
    address: clientAddress(request.headers) ?? undefined,
  });
  // The cookie lives to the hard limit and is never re-sent; expiresAt (idle) is enforced on each read.
  return { cookie: serializeSessionCookie(token, cookieExpiry(now)) };
}

export async function readSession(request: Request, now: Date): Promise<Session | null> {
  const token = readSessionCookie(request.headers.get("cookie"));
  if (!token) return null;
  const tokenHash = hashToken(token);
  if (!tokenHash) return null;

  const stored = await AuthSession.findOne({ tokenHash }).lean();
  if (!stored || sessionState(stored, now) === "expired") return null;

  const user = await AuthUser.findById(stored.userId).lean();
  if (!user || user.disabledAt) return null;
  // A session from before the password last changed belongs to the old password: refused even
  // when ending it was missed (a race with the change, or a password set outside the app).
  if (predatesPassword(stored.createdAt, user.passwordChangedAt)) return null;

  if (shouldTouch(stored.lastUsedAt, now)) {
    // best effort: a failed touch leaves the session valid for this request
    try {
      await AuthSession.updateOne(
        { _id: stored._id },
        { $set: { lastUsedAt: now, expiresAt: nextExpiry(stored.createdAt, now) } },
      );
    } catch {
      console.error("session touch failed");
    }
  }

  return {
    id: String(stored._id),
    user: { id: String(user._id), email: user.email, name: user.name, role: user.role },
    createdAt: stored.createdAt,
    reauthAt: stored.reauthAt ?? undefined,
  };
}


export async function endSession(id: string, userId: string): Promise<boolean> {
  if (!isObjectId(id)) return false;
  const result = await AuthSession.deleteOne({ _id: id, userId });
  return result.deletedCount === 1;
}

/** Ends every session of the person except `keepId` (all of them when null). A malformed id ends nothing. */
export async function endOtherSessions(userId: string, keepId: string | null): Promise<void> {
  if (keepId !== null && !isObjectId(keepId)) return;
  await AuthSession.deleteMany(keepId ? { userId, _id: { $ne: keepId } } : { userId });
}

export async function markRecent(id: string, userId: string, now: Date): Promise<boolean> {
  if (!isObjectId(id)) return false;
  const result = await AuthSession.updateOne({ _id: id, userId }, { $set: { reauthAt: now } });
  return result.matchedCount === 1;
}
