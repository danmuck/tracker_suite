// Sign-in throttling, as pure rules. Failures are counted per window; once the limit is reached
// each further attempt records a block that doubles (60, 120, 240 ... 3600 seconds).
export const EMAIL_LIMIT = 5;
export const ADDRESS_LIMIT = 20;
export const WINDOW_MS = 15 * 60 * 1000;

const FIRST_WAIT_S = 60;
const MAX_WAIT_S = 3600;
const EXPIRY_MARGIN_MS = 60 * 1000;

export type ThrottleState = { count: number; windowStart: Date; blockedUntil?: Date };

/** Seconds to wait once `count` failures are recorded and the limit is reached. */
function waitSeconds(count: number, limit: number): number {
  const doublings = Math.min(Math.max(0, count - limit), 20);
  return Math.min(MAX_WAIT_S, FIRST_WAIT_S * 2 ** doublings);
}

function blockActive(state: ThrottleState, now: Date): boolean {
  return state.blockedUntil !== undefined && state.blockedUntil.getTime() > now.getTime();
}

function windowOver(state: ThrottleState, now: Date): boolean {
  return now.getTime() - state.windowStart.getTime() >= WINDOW_MS;
}

export function throttleDecision(
  state: ThrottleState | null,
  limit: number,
  now: Date,
): { allowed: boolean; retryAfterSeconds: number } {
  if (!state) return { allowed: true, retryAfterSeconds: 0 };
  if (blockActive(state, now)) {
    const left = Math.ceil((state.blockedUntil!.getTime() - now.getTime()) / 1000);
    return { allowed: false, retryAfterSeconds: left };
  }
  if (windowOver(state, now)) return { allowed: true, retryAfterSeconds: 0 };
  if (state.count < limit) return { allowed: true, retryAfterSeconds: 0 };
  return { allowed: false, retryAfterSeconds: waitSeconds(state.count, limit) };
}

/** The state after one more failed (or refused) attempt. `expiresAt` is for the TTL index. */
export function afterFailure(
  state: ThrottleState | null,
  limit: number,
  now: Date,
): { count: number; windowStart: Date; blockedUntil?: Date; expiresAt: Date } {
  const fresh = !state || (windowOver(state, now) && !blockActive(state, now));
  const count = fresh ? 1 : state!.count + 1;
  const windowStart = fresh ? now : state!.windowStart;
  let blockedUntil: Date | undefined;
  if (count > limit) {
    blockedUntil = new Date(now.getTime() + waitSeconds(count - 1, limit) * 1000);
  }
  const latest = Math.max(windowStart.getTime() + WINDOW_MS, blockedUntil?.getTime() ?? 0);
  const next: { count: number; windowStart: Date; blockedUntil?: Date; expiresAt: Date } = {
    count,
    windowStart,
    expiresAt: new Date(latest + EXPIRY_MARGIN_MS),
  };
  if (blockedUntil) next.blockedUntil = blockedUntil;
  return next;
}
