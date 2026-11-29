// The audit trail. Never holds a password, token or code: only who, what and from where.
import AuthEvent from "@/models/auth/AuthEvent";
import { clientAddress } from "./client-address";

export type AuthEventKind =
  | "sign_in"
  | "sign_in_failed"
  | "reauth_failed"
  | "sign_out"
  | "recovery"
  | "recovery_failed"
  | "reset_created"
  | "reset_used"
  | "reset_failed"
  | "invite_created"
  | "invite_accepted"
  | "invite_failed"
  | "invite_deleted"
  | "password_changed"
  | "password_change_failed"
  | "recovery_codes_regenerated"
  | "session_ended"
  | "user_disabled"
  | "user_enabled"
  | "password_reset_by_script";

/**
 * Records an event. Never throws: a failed audit write is logged by kind only. `request` is null
 * for a script run in a terminal, which has no address or user agent.
 */
export async function recordEvent(
  kind: AuthEventKind,
  request: Request | null,
  details: { userId?: string; email?: string },
): Promise<void> {
  try {
    const userAgent = request?.headers.get("user-agent");
    await AuthEvent.create({
      kind,
      userId: details.userId,
      email: details.email?.trim().toLowerCase(),
      address: (request && clientAddress(request.headers)) ?? undefined,
      userAgent: userAgent ? userAgent.slice(0, 300) : undefined,
      at: new Date(),
    });
  } catch {
    console.error(`auth event not recorded: ${kind}`);
  }
}
