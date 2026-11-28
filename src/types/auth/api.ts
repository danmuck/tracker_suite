// Shapes of the /api/auth/** answers and bodies. Dates arrive as ISO strings.

export type Role = "admin" | "member";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

export interface SessionInfo {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  userAgent?: string;
  address?: string;
  current: boolean;
}

export interface Person {
  id: string;
  email: string;
  name: string;
  role: Role;
  disabledAt?: string;
  createdAt: string;
}

export interface InviteInfo {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  expiresAt: string;
}

export interface AuthEventInfo {
  kind: string;
  email?: string;
  userId?: string;
  address?: string;
  userAgent?: string;
  at: string;
}

/** New recovery codes, shown once: after an invite, a recovery, a reset link, a password change or on request. */
export interface Codes {
  codes: string[];
}

export interface SignInInput {
  email: string;
  password: string;
}

export interface AcceptInviteInput {
  token: string;
  password: string;
}

export interface RecoverInput {
  email: string;
  code: string;
  password: string;
}

export interface RedeemResetInput {
  token: string;
  password: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  password: string;
}
