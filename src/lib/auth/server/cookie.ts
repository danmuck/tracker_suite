// The session cookie. `__Host-` needs Secure, so it is used in production only; local
// development runs over plain http.
type Env = Record<string, string | undefined>;

const EPOCH = "Thu, 01 Jan 1970 00:00:00 GMT";

function isProduction(env: Env): boolean {
  return env.NODE_ENV === "production";
}

export function sessionCookieName(env: Env = process.env): string {
  return isProduction(env) ? "__Host-ts_session" : "ts_session";
}

function build(value: string, env: Env, maxAge: number, expires: string): string {
  const parts = [
    `${sessionCookieName(env)}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
    `Expires=${expires}`,
  ];
  if (isProduction(env)) parts.push("Secure");
  return parts.join("; ");
}

export function serializeSessionCookie(token: string, expiresAt: Date, env: Env = process.env): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  return build(token, env, maxAge, expiresAt.toUTCString());
}

export function clearSessionCookie(env: Env = process.env): string {
  return build("", env, 0, EPOCH);
}

/** The session cookie's value from a Cookie header, or null. */
export function readSessionCookie(cookieHeader: string | null, env: Env = process.env): string | null {
  if (!cookieHeader) return null;
  const name = sessionCookieName(env);
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    const value = part.slice(eq + 1).trim();
    return value === "" ? null : value;
  }
  return null;
}
