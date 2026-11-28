// Sessions over AuthSession. The cookie holds a random token; only its SHA-256 hash is stored.
import AuthSession from "@/models/auth/AuthSession";
import AuthUser from "@/models/auth/AuthUser";
import { clientAddress } from "./client-address";
import { readSessionCookie, serializeSessionCookie } from "./cookie";
import type { Session, SessionUser } from "./guard-rules";
import { nextExpiry, sessionState, shouldTouch } from "./session-rules";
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
  return { cookie: serializeSessionCookie(token, expiresAt) };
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
    reauthAt: stored.reauthAt ?? undefined,
  };
}

export async function endSession(id: string): Promise<void> {
  await AuthSession.deleteOne({ _id: id });
}

/** Ends every session of the person except `keepId` (all of them when null). */
export async function endOtherSessions(userId: string, keepId: string | null): Promise<void> {
  await AuthSession.deleteMany(keepId ? { userId, _id: { $ne: keepId } } : { userId });
}

export async function markRecent(id: string, now: Date): Promise<void> {
  await AuthSession.updateOne({ _id: id }, { $set: { reauthAt: now } });
}
