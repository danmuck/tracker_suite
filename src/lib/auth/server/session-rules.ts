// Session timing. A limit is reached at its exact instant: one millisecond earlier is still fine.
export const IDLE_MS = 14 * 24 * 60 * 60 * 1000;
export const HARD_MS = 60 * 24 * 60 * 60 * 1000;
export const TOUCH_MS = 5 * 60 * 1000;
export const REAUTH_MS = 10 * 60 * 1000;

export function sessionState(
  s: { createdAt: Date; lastUsedAt: Date; expiresAt: Date },
  now: Date,
): "ok" | "expired" {
  const t = now.getTime();
  if (t >= s.expiresAt.getTime()) return "expired";
  if (t - s.lastUsedAt.getTime() >= IDLE_MS) return "expired";
  if (t - s.createdAt.getTime() >= HARD_MS) return "expired";
  return "ok";
}

/**
 * Whether a session began before the person's password last changed, so it belongs to the old
 * password and is refused. Strictly earlier: a session made in the same millisecond as the change
 * (the change's own new session, an invite's first session) stays valid.
 */
export function predatesPassword(createdAt: Date, passwordChangedAt: Date | null | undefined): boolean {
  return passwordChangedAt != null && createdAt.getTime() < passwordChangedAt.getTime();
}

/** The sooner of now + idle limit and createdAt + hard limit. */
export function nextExpiry(createdAt: Date, now: Date): Date {
  return new Date(Math.min(now.getTime() + IDLE_MS, createdAt.getTime() + HARD_MS));
}

/** Whether lastUsedAt is old enough to be worth writing again. */
export function shouldTouch(lastUsedAt: Date, now: Date): boolean {
  return now.getTime() - lastUsedAt.getTime() >= TOUCH_MS;
}

/** Whether the password was entered within the recent sign-in window. */
export function isRecent(reauthAt: Date | undefined, now: Date): boolean {
  if (!reauthAt) return false;
  const age = now.getTime() - reauthAt.getTime();
  return age >= 0 && age < REAUTH_MS;
}

/** How long the browser may keep the cookie: the hard limit. Only an upper bound; the server enforces idle expiry on every read. */
export function cookieExpiry(createdAt: Date): Date {
  return new Date(createdAt.getTime() + HARD_MS);
}
