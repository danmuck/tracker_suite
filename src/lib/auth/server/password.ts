import { randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import { normalizePassword } from "../password-rules";
import { once } from "../../data/once";
import { HashBusyError, hashGate } from "./hash-gate";

// Argon2id parameters. Raising any of them makes needsRehash true for older hashes.
export const ARGON2_MEMORY_KIB = 65536;
export const ARGON2_TIME_COST = 3;
export const ARGON2_PARALLELISM = 1;

// No `algorithm` option: @node-rs/argon2 defaults to Argon2id, and its `Algorithm` is a
// `const enum` that cannot be inlined by the type-stripping test runner. Tests check the prefix.
// Longer input is refused before any hashing.
const MAX_PASSWORD_LENGTH = 512;

const OPTIONS = {
  memoryCost: ARGON2_MEMORY_KIB,
  timeCost: ARGON2_TIME_COST,
  parallelism: ARGON2_PARALLELISM,
};

/** Hashes the normalised password (see normalizePassword), so callers cannot skip normalising. */
export async function hashPassword(password: string): Promise<string> {
  if (password.length > MAX_PASSWORD_LENGTH) throw new Error("Password is too long");
  return hashGate(() => hash(normalizePassword(password), OPTIONS));
}

/**
 * True when the password matches. A malformed hash or any library error is false; a full hash gate
 * is HashBusyError (the request is answered 503, not as a wrong password).
 */
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  // Unreachable through the routes: their validators already cap passwords at 512 characters, so
  // this early return cannot be told apart by timing from a real attempt.
  if (password.length > MAX_PASSWORD_LENGTH) return false;
  try {
    return await hashGate(() => verify(storedHash, normalizePassword(password)));
  } catch (error) {
    if (error instanceof HashBusyError) throw error;
    return false;
  }
}

const PHC = /^\$argon2id\$v=\d+\$m=(\d+),t=(\d+),p=(\d+)\$/;

/** True when the hash is not Argon2id at the current parameters (or does not parse). */
export function needsRehash(storedHash: string): boolean {
  const match = PHC.exec(storedHash);
  if (!match) return true;
  const [m, t, p] = [Number(match[1]), Number(match[2]), Number(match[3])];
  return m < ARGON2_MEMORY_KIB || t < ARGON2_TIME_COST || p < ARGON2_PARALLELISM;
}

/**
 * A hash of a random value, for verifying against when the account is unknown so timing matches.
 * Computed on the first call and shared after; a failure reaches that call's caller only (never an
 * unhandled rejection) and the next call tries again.
 */
export const dummyHash: () => Promise<string> = once(() => hashPassword(randomBytes(32).toString("hex")));
