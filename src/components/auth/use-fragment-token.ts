"use client";

import { useEffect, useRef, useState } from "react";

/**
 * The token in the address fragment (`/invite#<token>`), read once and then removed from the address.
 * `undefined` until read, `null` when there is none. It stays in component state only.
 */
export function useFragmentToken(): string | null | undefined {
  const read = useRef<string | null | undefined>(undefined);
  const [token, setToken] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // Strict mode runs effects twice: the second run must not find the fragment already gone.
    if (read.current === undefined) {
      const raw = window.location.hash.replace(/^#/, "");
      read.current = raw || null;
      if (window.location.hash) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    }
    setToken(read.current);
  }, []);
  return token;
}
