"use client";

import useSWR from "swr";
import { serverFetcher } from "@/hooks/request";
import { NO_RETRY_ON_STATUS } from "@/hooks/swr-options";
import { IS_DEMO } from "@/lib/data/mode";
import type { SessionUser } from "@/types/auth/api";

export const SESSION_URL = "/api/auth/session";

/** `user` is undefined while loading, null when signed out (and always in the demo, which has no sign-in). */
export function useSession() {
  const { data, error, isLoading, mutate } = useSWR(IS_DEMO ? null : SESSION_URL, serverFetcher, NO_RETRY_ON_STATUS);
  const user: SessionUser | null | undefined = IS_DEMO ? null : data ? ((data.user as SessionUser | null) ?? null) : undefined;
  return { user, isLoading: IS_DEMO ? false : isLoading, error: IS_DEMO ? undefined : (error as Error | undefined), mutate };
}
