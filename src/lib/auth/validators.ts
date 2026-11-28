// Input shapes for the auth routes. Browser-safe. New passwords are further checked with
// passwordProblem in the route; here a password only has to be present and not absurdly long
// (so it is refused before any hashing).
import { z } from "zod";

// Trimmed and lowercased first, so the checks see the address as it is stored.
const email = z.string().trim().toLowerCase().min(1).max(254).email("Enter a valid email address");
const password = z.string().min(1).max(512);
const token = z.string().min(1).max(256);

export const signInSchema = z.object({ email, password });
export const inviteCreateSchema = z.object({ email, name: z.string().trim().min(1).max(100) });
export const inviteAcceptSchema = z.object({ token, password });
export const recoverSchema = z.object({ email, code: z.string().trim().min(1).max(64), password });
export const resetCreateSchema = z.object({ userId: z.string().min(1).max(64) });
export const resetUseSchema = z.object({ token, password });
export const reauthSchema = z.object({ password });
export const passwordChangeSchema = z.object({ currentPassword: password, password });
