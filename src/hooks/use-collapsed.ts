"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Which overview sections are collapsed, remembered in this browser
 * (localStorage). Each section has its own id, so pages collapse independently.
 */
const STORAGE_KEY = "finance.overview.collapsed";

let state: Record<string, true> = {};
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const p = JSON.parse(raw);
    if (!p || typeof p !== "object") return;
    const next: Record<string, true> = {};
    for (const [id, value] of Object.entries(p)) if (value === true) next[id] = true;
    state = next;
  } catch {
    state = {};
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function set(id: string, collapsed: boolean) {
  load();
  const next = { ...state };
  if (collapsed) next[id] = true;
  else delete next[id];
  state = next;
  try {
    if (Object.keys(state).length === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // storage unavailable: the choice still holds until the page reloads
  }
  listeners.forEach((l) => l());
}

export function useCollapsed(id: string): [boolean, (collapsed: boolean) => void] {
  const collapsed = useSyncExternalStore(
    subscribe,
    () => {
      load();
      return state[id] === true;
    },
    // Expanded on the server, so the first client render matches it
    () => false,
  );
  const setCollapsed = useCallback((next: boolean) => set(id, next), [id]);
  return [collapsed, setCollapsed];
}
