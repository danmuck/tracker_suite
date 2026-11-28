/** Goes to another page with a full load, which drops every cached answer from the signed-out state. */
export function goTo(path: string): void {
  window.location.assign(path);
}

/** The message under a failed request: the server's words, or a plain one when no answer came. */
export function failureMessage(err: unknown): string {
  if (err instanceof Error && "status" in err) {
    const wait = (err as { retryAfterSeconds?: number }).retryAfterSeconds;
    if ((err as { status: number }).status === 429) {
      if (wait === undefined) return "Too many attempts. Try again later.";
      const minutes = Math.max(1, Math.ceil(wait / 60));
      return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
    }
    return err.message;
  }
  return "Could not reach the server. Try again.";
}
