"use client";

import useSWR from "swr";
import { serverFetcher, serverSend } from "@/hooks/request";
import { NO_RETRY_ON_STATUS } from "@/hooks/swr-options";
import type {
  AcceptInviteInput,
  AuthEventInfo,
  ChangePasswordInput,
  Codes,
  InviteInfo,
  Person,
  RecoverInput,
  RedeemResetInput,
  SessionInfo,
  SessionUser,
  SignInInput,
} from "@/types/auth/api";

const id = encodeURIComponent;

// Reads. Pass `enabled = false` to skip the request (for example when the person is not an admin).
function useList<T>(url: string, key: string, enabled: boolean) {
  const { data, error, isLoading, mutate } = useSWR(enabled ? url : null, serverFetcher, NO_RETRY_ON_STATUS);
  return { items: ((data && data[key]) || []) as T[], isLoading, error: error as Error | undefined, mutate };
}

export function useSessions() {
  const { items, ...rest } = useList<SessionInfo>("/api/auth/sessions", "sessions", true);
  return { sessions: items, ...rest };
}

export function usePeople(enabled = true) {
  const { items, ...rest } = useList<Person>("/api/auth/users", "users", enabled);
  return { people: items, ...rest };
}

export function useInvites(enabled = true) {
  const { items, ...rest } = useList<InviteInfo>("/api/auth/invites", "invites", enabled);
  return { invites: items, ...rest };
}

export function useAuthEvents(enabled = true) {
  const { items, ...rest } = useList<AuthEventInfo>("/api/auth/events", "events", enabled);
  return { events: items, ...rest };
}

// Writes: one function per route.
export const signIn = (input: SignInInput) => serverSend<{ user: SessionUser }>("/api/auth/sign-in", "POST", input);
export const signOut = () => serverSend<{ ok: true }>("/api/auth/sign-out", "POST");
export const reauth = (password: string) => serverSend<{ ok: true }>("/api/auth/reauth", "POST", { password });

export const createInvite = (input: { email: string; name: string }) =>
  serverSend<{ token: string; invite: InviteInfo }>("/api/auth/invites", "POST", input);
export const deleteInvite = (inviteId: string) => serverSend<{ ok: true }>(`/api/auth/invites/${id(inviteId)}`, "DELETE");
export const acceptInvite = (input: AcceptInviteInput) =>
  serverSend<{ user: SessionUser } & Codes>("/api/auth/invite/accept", "POST", input);

export const recoverWithCode = (input: RecoverInput) => serverSend<Codes>("/api/auth/recover", "POST", input);
export const createReset = (userId: string) =>
  serverSend<{ token: string; expiresAt: string }>("/api/auth/resets", "POST", { userId });
export const redeemReset = (input: RedeemResetInput) => serverSend<Codes>("/api/auth/reset/use", "POST", input);

// A change replaces the recovery codes too: the new ones come back, to be shown once.
export const changePassword = (input: ChangePasswordInput) => serverSend<Codes>("/api/auth/password", "POST", input);
export const regenerateCodes = () => serverSend<Codes>("/api/auth/recovery-codes", "POST");
export const endSession = (sessionId: string) => serverSend<{ ok: true }>(`/api/auth/sessions/${id(sessionId)}`, "DELETE");

export const disablePerson = (userId: string) => serverSend<{ ok: true }>(`/api/auth/users/${id(userId)}/disable`, "POST");
export const enablePerson = (userId: string) => serverSend<{ ok: true }>(`/api/auth/users/${id(userId)}/enable`, "POST");
