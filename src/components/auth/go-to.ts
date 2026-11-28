import { RequestError } from "@/lib/data/request-error";

/** Goes to another page with a full load, which drops every cached answer from the signed-out state. */
export function goTo(path: string): void {
  window.location.assign(path);
}

const UNREACHABLE = "Could not reach the server. Try again.";

/**
 * The message under a failed request: the server's words for a refusal (4xx), the wait for a 429,
 * and a plain one when no answer came or the server failed (5xx), which never shows a status.
 */
export function failureMessage(err: unknown): string {
  if (!(err instanceof RequestError) || err.status >= 500) return UNREACHABLE;
  if (err.status === 429) {
    const wait = err.retryAfterSeconds;
    if (wait === undefined) return "Too many attempts. Try again later.";
    const minutes = Math.max(1, Math.ceil(wait / 60));
    return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
  }
  return err.message;
}

const SIGN_IN_REQUIRED = "Sign in required";

/** Whether a request was refused because the session is gone (ended, expired, or the person disabled). */
export function isSignedOut(err: unknown): boolean {
  return err instanceof RequestError && err.status === 401 && err.message === SIGN_IN_REQUIRED;
}

export const INVALID_LINK_MESSAGE = "This link is not valid or has expired";

/** Whether an invite or reset link was refused as unknown, used or expired. */
export function isInvalidLink(err: unknown): boolean {
  return err instanceof RequestError && err.status === 400 && err.message === INVALID_LINK_MESSAGE;
}
