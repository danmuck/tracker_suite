// Sign-in throttling over AuthThrottle. An attempt is counted BEFORE it is verified, atomically, so
// parallel attempts cannot all slip under the limit. A refused attempt is never counted. The pure
// transitions are in throttle-rules.ts.
import AuthThrottle from "@/models/auth/AuthThrottle";
import { clientAddress } from "./client-address";
import { HashBusyError } from "./hash-gate";
import {
  ADDRESS_LIMIT,
  EMAIL_LIMIT,
  refundState,
  takeState,
  type TakeRecord,
  type ThrottleState,
} from "./throttle-rules";

export type ThrottleKey = { key: string; limit: number };

function addressKeys(request: Request): ThrottleKey[] {
  const address = clientAddress(request.headers);
  return address ? [{ key: `addr:${address}`, limit: ADDRESS_LIMIT }] : [];
}

/** `email:<email>` (when not empty) and, when a trusted proxy names the caller, `addr:<address>`. */
export function throttleKeys(request: Request, email?: string): ThrottleKey[] {
  const keys: ThrottleKey[] = [];
  const trimmed = email?.trim().toLowerCase();
  if (trimmed) keys.push({ key: `email:${trimmed}`, limit: EMAIL_LIMIT });
  return [...keys, ...addressKeys(request)];
}

/**
 * For a password check inside a live session (reauth, the current password on a change):
 * `reauth:<userId>` and the address key. Not the sign-in `email:` key, so failures here never lock
 * sign-in, and a locked sign-in never stops a signed-in person confirming their password.
 */
export function reauthKeys(request: Request, userId: string): ThrottleKey[] {
  return [{ key: `reauth:${userId}`, limit: EMAIL_LIMIT }, ...addressKeys(request)];
}

/** Keys cleared outright by a verified success (a person's own failures), not just given back. */
const clearedOnSuccess = (key: string) => key.startsWith("email:") || key.startsWith("reauth:");

/** The attempt counted by takeAttempt: each key with what its take did, until settled or given back. */
export type Attempt = { keys: Array<ThrottleKey & { record: TakeRecord }>; done: boolean };

type Stored = { count: number; windowStart: Date; blockedUntil?: Date | null };
type Next = { count: number; windowStart: Date; blockedUntil?: Date; expiresAt: Date };

// Rounds a key is re-read and re-written after losing a race. Every lost round means another
// attempt on that key was counted, so a burst of N parallel attempts needs about N rounds at most;
// beyond this cap the request fails closed (500). 8 was too few: 20 parallel attempts lost.
const ATTEMPTS = 64;

/** A short random pause after a lost race, so the losers do not all collide again on the next read. */
function backoff(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.random() * 5));
}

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

async function refund(key: string, record: TakeRecord): Promise<void> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const doc = await AuthThrottle.findOne({ key }).lean<Stored>();
    const next = refundState(asState(doc), record);
    if (!next) return;
    if (await writeIfUnchanged(key, doc, next)) return;
    await backoff();
  }
  throw new Error("throttle attempt not given back: too much contention");
}

/**
 * Counts one attempt against every key, before it is verified. Refused when any key refuses (the
 * longest wait wins), and then every key already taken is given back as it was read. Of K parallel
 * attempts on a fresh key, exactly `limit` are allowed.
 */
export async function takeAttempt(
  keys: ThrottleKey[],
  now: Date,
): Promise<{ allowed: false; retryAfterSeconds: number } | { allowed: true; attempt: Attempt }> {
  const attempt: Attempt = { keys: [], done: false };
  try {
    for (const k of keys) {
      let record: TakeRecord | null = null;
      for (let round = 0; round < ATTEMPTS && !record; round++) {
        const doc = await AuthThrottle.findOne({ key: k.key }).lean<Stored>();
        const result = takeState(asState(doc), k.limit, now);
        if (!result.allowed) {
          await giveBack(attempt);
          return { allowed: false, retryAfterSeconds: result.retryAfterSeconds };
        }
        if (await writeIfUnchanged(k.key, doc, result.next)) record = result.record;
        else await backoff();
      }
      if (!record) throw new Error("throttle attempt not counted: too much contention");
      attempt.keys.push({ ...k, record });
    }
  } catch (error) {
    await giveBack(attempt).catch(() => undefined);
    throw error;
  }
  return { allowed: true, attempt };
}

/** After a verified success: the email or reauth key is cleared, every other key gets its attempt back. */
export async function settleSuccess(attempt: Attempt): Promise<void> {
  if (attempt.done) return;
  attempt.done = true;
  for (const { key, record } of attempt.keys) {
    if (clearedOnSuccess(key)) await clearFailures(key);
    else await refund(key, record);
  }
}

/** Gives the whole attempt back, as if it never came (nothing was verified). Once only. */
export async function giveBack(attempt: Attempt): Promise<void> {
  if (attempt.done) return;
  attempt.done = true;
  for (const { key, record } of attempt.keys) await refund(key, record);
}

/**
 * Runs the work behind a counted attempt. A full hash gate (HashBusyError) means nothing was
 * verified, so the attempt is given back (unless already settled) before the error goes on to the
 * route's 503.
 */
export async function refundWhenBusy<T>(attempt: Attempt, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HashBusyError) await giveBack(attempt);
    throw error;
  }
}

export async function clearFailures(key: string): Promise<void> {
  await AuthThrottle.deleteOne({ key });
}
