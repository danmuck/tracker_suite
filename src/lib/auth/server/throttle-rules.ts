// Sign-in throttling, as pure rules. `count` is the attempts that were allowed (each is counted
// before it is verified, and given back by refundState when it succeeds on a non-email key). A
// refused attempt (429) is never counted.
// From the limit-th failure on, each failure blocks for 60, 120, 240 ... 3600 seconds, and
// Retry-After is always the time left on the stored block, so a client that obeys it is let in.
export const EMAIL_LIMIT = 5;
export const ADDRESS_LIMIT = 20;
export const WINDOW_MS = 15 * 60 * 1000;

const FIRST_WAIT_S = 60;
const MAX_WAIT_S = 3600;

export type ThrottleState = { count: number; windowStart: Date; blockedUntil?: Date };

/** The moment the state stops counting: 15 minutes after its window began or its block ended. */
function staleAt(state: ThrottleState): number {
  const windowEnd = state.windowStart.getTime() + WINDOW_MS;
  const blockEnd = state.blockedUntil ? state.blockedUntil.getTime() + WINDOW_MS : 0;
  return Math.max(windowEnd, blockEnd);
}

function isStale(state: ThrottleState, now: Date): boolean {
  return now.getTime() >= staleAt(state);
}

export function throttleDecision(
  state: ThrottleState | null,
  // The limit shapes the block recorded by afterFailure; a decision only reads the stored block.
  _limit: number,
  now: Date,
): { allowed: boolean; retryAfterSeconds: number } {
  if (!state || isStale(state, now)) return { allowed: true, retryAfterSeconds: 0 };
  if (state.blockedUntil && state.blockedUntil.getTime() > now.getTime()) {
    const left = Math.ceil((state.blockedUntil.getTime() - now.getTime()) / 1000);
    return { allowed: false, retryAfterSeconds: Math.max(1, left) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

/** The state after an allowed attempt failed. `expiresAt` is for the TTL index. */
export function afterFailure(
  state: ThrottleState | null,
  limit: number,
  now: Date,
): { count: number; windowStart: Date; blockedUntil?: Date; expiresAt: Date } {
  const fresh = !state || isStale(state, now);
  const count = fresh ? 1 : state!.count + 1;
  const windowStart = fresh ? now : state!.windowStart;
  const next: { count: number; windowStart: Date; blockedUntil?: Date; expiresAt: Date } = {
    count,
    windowStart,
    expiresAt: new Date(0),
  };
  if (count >= limit) {
    const wait = Math.min(MAX_WAIT_S, FIRST_WAIT_S * 2 ** Math.min(count - limit, 20));
    next.blockedUntil = new Date(now.getTime() + wait * 1000);
  }
  next.expiresAt = new Date(staleAt(next));
  return next;
}

type Next = { count: number; windowStart: Date; blockedUntil?: Date; expiresAt: Date };

/**
 * What one allowed take did to a key's block: the block it read (none when the state was absent or
 * stale) and the block it stored. Giving the attempt back restores `before`.
 */
export type TakeRecord = { before?: Date; after?: Date };

/** One attempt arriving: refused with the wait left, or allowed with the state to store and its record. */
export function takeState(
  state: ThrottleState | null,
  limit: number,
  now: Date,
): { allowed: false; retryAfterSeconds: number } | { allowed: true; next: Next; record: TakeRecord } {
  const decision = throttleDecision(state, limit, now);
  if (!decision.allowed) return { allowed: false, retryAfterSeconds: decision.retryAfterSeconds };
  const next = afterFailure(state, limit, now);
  const before = state && !isStale(state, now) ? state.blockedUntil : undefined;
  return { allowed: true, next, record: { before, after: next.blockedUntil } };
}

const sameMoment = (a?: Date, b?: Date) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/**
 * The state after giving back the attempt `record` took, or null when there is nothing to change.
 * The count drops by one and the block is the one read before that take (even an expired one: the
 * state then turns stale when it did before), so a take and its refund leave the key as it was. When
 * the stored block is no longer the one that take set, a later attempt set it, and it stays.
 */
export function refundState(state: ThrottleState | null, record: TakeRecord): Next | null {
  if (!state || state.count <= 0) return null;
  const count = state.count - 1;
  const next: Next = { count, windowStart: state.windowStart, expiresAt: new Date(0) };
  const blockedUntil = sameMoment(state.blockedUntil, record.after) ? record.before : state.blockedUntil;
  if (blockedUntil) next.blockedUntil = blockedUntil;
  next.expiresAt = new Date(staleAt(next));
  return next;
}
