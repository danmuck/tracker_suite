// Sign-in throttling over AuthThrottle. The rules are in throttle-rules.ts: a refused attempt is
// never recorded, so recordFailure is called only after an allowed attempt failed.
import AuthThrottle from "@/models/auth/AuthThrottle";
import { clientAddress } from "./client-address";
import { ADDRESS_LIMIT, EMAIL_LIMIT, afterFailure, throttleDecision, type ThrottleState } from "./throttle-rules";

export type ThrottleKey = { key: string; limit: number };

/** `email:<email>` and, when a trusted proxy names the caller, `addr:<address>`. */
export function throttleKeys(request: Request, email?: string): ThrottleKey[] {
  const keys: ThrottleKey[] = [];
  if (email !== undefined) keys.push({ key: `email:${email.trim().toLowerCase()}`, limit: EMAIL_LIMIT });
  const address = clientAddress(request.headers);
  if (address) keys.push({ key: `addr:${address}`, limit: ADDRESS_LIMIT });
  return keys;
}

type Stored = { count: number; windowStart: Date; blockedUntil?: Date | null };

function asState(doc: Stored | null): ThrottleState | null {
  if (!doc) return null;
  return { count: doc.count, windowStart: doc.windowStart, blockedUntil: doc.blockedUntil ?? undefined };
}

/** Refused when any key refuses; the longest wait wins. */
export async function checkThrottle(
  keys: ThrottleKey[],
  now: Date,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  if (keys.length === 0) return { allowed: true, retryAfterSeconds: 0 };
  const docs = await AuthThrottle.find({ key: { $in: keys.map((k) => k.key) } }).lean<(Stored & { key: string })[]>();
  let retryAfterSeconds = 0;
  for (const { key, limit } of keys) {
    const doc = docs.find((d) => d.key === key) ?? null;
    const decision = throttleDecision(asState(doc), limit, now);
    if (!decision.allowed) retryAfterSeconds = Math.max(retryAfterSeconds, decision.retryAfterSeconds);
  }
  return { allowed: retryAfterSeconds === 0, retryAfterSeconds };
}

const ATTEMPTS = 8;

// Read, compute with afterFailure, then write only if the stored count and window are still what
// was read (a conditional update); a lost race re-reads and tries again, so no failure is lost.
async function recordOne({ key, limit }: ThrottleKey, now: Date): Promise<void> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const doc = await AuthThrottle.findOne({ key }).lean<Stored>();
    const next = afterFailure(asState(doc), limit, now);
    const set = {
      count: next.count,
      windowStart: next.windowStart,
      expiresAt: next.expiresAt,
      ...(next.blockedUntil ? { blockedUntil: next.blockedUntil } : {}),
    };
    try {
      if (!doc) {
        const result = await AuthThrottle.updateOne({ key }, { $setOnInsert: { key, ...set } }, { upsert: true });
        if (result.upsertedCount === 1) return;
      } else {
        const result = await AuthThrottle.updateOne(
          { key, count: doc.count, windowStart: doc.windowStart },
          { $set: set, ...(next.blockedUntil ? {} : { $unset: { blockedUntil: "" } }) },
        );
        if (result.matchedCount === 1) return;
      }
    } catch (error) {
      // a concurrent first failure won the unique-key insert: read it and go again
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }
  throw new Error("throttle failure not recorded: too much contention");
}

/** Counts one failed attempt against every key. Call only after an allowed attempt failed. */
export async function recordFailure(keys: ThrottleKey[], now: Date): Promise<void> {
  await Promise.all(keys.map((k) => recordOne(k, now)));
}

export async function clearFailures(key: string): Promise<void> {
  await AuthThrottle.deleteOne({ key });
}
