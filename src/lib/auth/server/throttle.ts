// Sign-in throttling over AuthThrottle. An attempt is counted BEFORE it is verified, atomically, so
// parallel attempts cannot all slip under the limit. A refused attempt is never counted. The pure
// transitions are in throttle-rules.ts.
import AuthThrottle from "@/models/auth/AuthThrottle";
import { clientAddress } from "./client-address";
import {
  ADDRESS_LIMIT,
  EMAIL_LIMIT,
  refundState,
  takeState,
  type ThrottleState,
} from "./throttle-rules";

export type ThrottleKey = { key: string; limit: number };

/** `email:<email>` (when not empty) and, when a trusted proxy names the caller, `addr:<address>`. */
export function throttleKeys(request: Request, email?: string): ThrottleKey[] {
  const keys: ThrottleKey[] = [];
  const trimmed = email?.trim().toLowerCase();
  if (trimmed) keys.push({ key: `email:${trimmed}`, limit: EMAIL_LIMIT });
  const address = clientAddress(request.headers);
  if (address) keys.push({ key: `addr:${address}`, limit: ADDRESS_LIMIT });
  return keys;
}

type Stored = { count: number; windowStart: Date; blockedUntil?: Date | null };
type Next = { count: number; windowStart: Date; blockedUntil?: Date; expiresAt: Date };

const ATTEMPTS = 8;

function asState(doc: Stored | null): ThrottleState | null {
  if (!doc) return null;
  return { count: doc.count, windowStart: doc.windowStart, blockedUntil: doc.blockedUntil ?? undefined };
}

function setOf(next: Next) {
  return {
    count: next.count,
    windowStart: next.windowStart,
    expiresAt: next.expiresAt,
    ...(next.blockedUntil ? { blockedUntil: next.blockedUntil } : {}),
  };
}

// Writes `next` only if the stored count and window are still what was read; false on a lost race.
async function writeIfUnchanged(key: string, doc: Stored | null, next: Next): Promise<boolean> {
  try {
    if (!doc) {
      const result = await AuthThrottle.updateOne({ key }, { $setOnInsert: { key, ...setOf(next) } }, { upsert: true });
      return result.upsertedCount === 1;
    }
    const result = await AuthThrottle.updateOne(
      { key, count: doc.count, windowStart: doc.windowStart },
      { $set: setOf(next), ...(next.blockedUntil ? {} : { $unset: { blockedUntil: "" } }) },
    );
    return result.matchedCount === 1;
  } catch (error) {
    // a concurrent first attempt won the unique-key insert: read it and go again
    if ((error as { code?: number }).code === 11000) return false;
    throw error;
  }
}

async function refund(key: string, limit: number): Promise<void> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const doc = await AuthThrottle.findOne({ key }).lean<Stored>();
    const next = refundState(asState(doc), limit);
    if (!next) return;
    if (await writeIfUnchanged(key, doc, next)) return;
  }
  throw new Error("throttle attempt not given back: too much contention");
}

/**
 * Counts one attempt against every key, before it is verified. Refused when any key refuses (the
 * longest wait wins), and then nothing stays counted. Of K parallel attempts on a fresh key,
 * exactly `limit` are allowed.
 */
export async function takeAttempt(
  keys: ThrottleKey[],
  now: Date,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const taken: ThrottleKey[] = [];
  try {
    for (const k of keys) {
      let done = false;
      for (let attempt = 0; attempt < ATTEMPTS && !done; attempt++) {
        const doc = await AuthThrottle.findOne({ key: k.key }).lean<Stored>();
        const result = takeState(asState(doc), k.limit, now);
        if (!result.allowed) {
          for (const t of taken) await refund(t.key, t.limit);
          return { allowed: false, retryAfterSeconds: result.retryAfterSeconds };
        }
        done = await writeIfUnchanged(k.key, doc, result.next);
      }
      if (!done) throw new Error("throttle attempt not counted: too much contention");
      taken.push(k);
    }
  } catch (error) {
    for (const t of taken) await refund(t.key, t.limit).catch(() => undefined);
    throw error;
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

/** After a verified success: the email key is cleared, every other key gets its attempt back. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- `now` kept for a uniform signature with takeAttempt
export async function settleSuccess(keys: ThrottleKey[], _now: Date): Promise<void> {
  for (const { key, limit } of keys) {
    if (key.startsWith("email:")) await clearFailures(key);
    else await refund(key, limit);
  }
}

export async function clearFailures(key: string): Promise<void> {
  await AuthThrottle.deleteOne({ key });
}
