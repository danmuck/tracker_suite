// Sign-in throttling, as pure rules. `count` is the failed attempts that were allowed. A refused
// attempt (429) is never recorded: callers call afterFailure only after an allowed attempt fails.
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
