// Input shapes for the auth routes. Browser-safe. New passwords are further checked with
// passwordProblem in the route; here a password only has to be present and not absurdly long
// (so it is refused before any hashing).
import { z } from "zod";

// Trimmed and lowercased first, so the checks see the address as it is stored. Sign-in and recover
// only look an address up, so they take any stored form (an admin made by create-admin before the
// format check existed may have one such as admin@localhost); a new address must be an email address.
const email = z.string().trim().toLowerCase().min(1).max(254);
const newEmail = email.email("Enter a valid email address");

/** What is wrong with an address for a new account (invite, create-admin), or null. */
export function emailAddressProblem(value: string): string | null {
  const parsed = newEmail.safeParse(value);
  return parsed.success ? null : "Enter a valid email address";
}
const password = z.string().min(1).max(512);
const token = z.string().min(1).max(256);

export const signInSchema = z.object({ email, password });
export const inviteCreateSchema = z.object({ email: newEmail, name: z.string().trim().min(1).max(100) });
export const inviteAcceptSchema = z.object({ token, password });
export const recoverSchema = z.object({ email, code: z.string().trim().min(1).max(64), password });
export const resetCreateSchema = z.object({ userId: z.string().min(1).max(64) });
export const resetUseSchema = z.object({ token, password });
export const reauthSchema = z.object({ password });
export const passwordChangeSchema = z.object({ currentPassword: password, password });
