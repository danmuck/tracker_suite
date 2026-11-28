// Plain words for the kinds of auth event the server records (src/lib/auth/server/events.ts).
// Browser-safe: no server imports. event-labels.test.ts keeps the two lists in step.

export const EVENT_LABELS: Record<string, string> = {
  sign_in: "Signed in",
  sign_in_failed: "Sign in failed",
  reauth_failed: "Password confirmation failed",
  sign_out: "Signed out",
  recovery: "Password set with a recovery code",
  recovery_failed: "Recovery code refused",
  reset_created: "Reset link created",
  reset_used: "Password set with a reset link",
  reset_failed: "Reset link refused",
  invite_created: "Invite created",
  invite_accepted: "Invite accepted",
  invite_failed: "Invite link refused",
  invite_deleted: "Invite revoked",
  password_changed: "Password changed",
  password_change_failed: "Password change failed",
  recovery_codes_regenerated: "New recovery codes created",
  session_ended: "Session ended",
  user_disabled: "Person disabled",
  user_enabled: "Person enabled",
  password_reset_by_script: "Password set from the server terminal",
};

/** The label for an event kind; an unknown kind reads as its words ("something_new" → "Something new"). */
export function eventLabel(kind: string): string {
  if (Object.hasOwn(EVENT_LABELS, kind)) return EVENT_LABELS[kind];
  const words = kind.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
