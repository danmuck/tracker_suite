// Session, invite and reset tokens: 32 random bytes as base64url; only their SHA-256 hex is stored.
import { createHash, randomBytes } from "node:crypto";

const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: sha256Hex(token) };
}

/** The stored hash of a presented token, or null when it is not 43 base64url characters. */
export function hashToken(token: string): string | null {
  return TOKEN_SHAPE.test(token) ? sha256Hex(token) : null;
}
