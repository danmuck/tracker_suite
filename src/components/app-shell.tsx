"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { BirthdayBanner, useBirthdayYear } from "@/components/birthday-banner";
import { SiteHeader } from "@/components/site/site-header";
import { isAppPath } from "@/lib/modules";

/** The toggle's override, kept per tab so it survives a page reload. */
const OVERRIDE_KEY = "sidebar-override";

type Override = { inApp: boolean; open: boolean };

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function readOverride(): string | null {
  try {
    return window.sessionStorage.getItem(OVERRIDE_KEY);
  } catch {
    return null;
  }
}

function writeOverride(override: Override | null) {
  try {
    if (override) window.sessionStorage.setItem(OVERRIDE_KEY, JSON.stringify(override));
    else window.sessionStorage.removeItem(OVERRIDE_KEY);
  } catch {
    // Storage is unavailable: the toggle then does not stick, which is the safe fallback.
  }
  listeners.forEach((listener) => listener());
}

function parseOverride(raw: string | null): Override | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== "object" || value === null) return null;
    const { inApp, open } = value as Record<string, unknown>;
    return typeof inApp === "boolean" && typeof open === "boolean" ? { inApp, open } : null;
  } catch {
    return null;
  }
}

/**
 * The frame around every page: the nav bar on top, the sidebar under it, the page beside it.
 * The sidebar is collapsed on the landing page and expanded in the app; the toggle in the
 * nav bar overrides that until the next move between the two. The override survives a page
 * reload, so reloading (as loading or clearing sample data does) leaves the sidebar as it was.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const inApp = isAppPath(usePathname());
  const raw = useSyncExternalStore(subscribe, readOverride, () => null);
  const override = useMemo(() => parseOverride(raw), [raw]);
  const open = override && override.inApp === inApp ? override.open : inApp;

  const setOpen = useCallback((next: boolean) => writeOverride({ inApp, open: next }), [inApp]);

  const birthdayYear = useBirthdayYear();

  // Moving between the landing page and the app ends the override; the first mount does not.
  const lastInApp = useRef(inApp);
  useEffect(() => {
    if (lastInApp.current === inApp) return;
    lastInApp.current = inApp;
    writeOverride(null);
  }, [inApp]);

  return (
    <SidebarProvider
      open={open}
      onOpenChange={setOpen}
      className="flex-col"
      // The nav bar and the sidebar sit below the banner by this much.
      style={{ "--banner-h": birthdayYear ? "2.75rem" : "0px" } as React.CSSProperties}
    >
      {birthdayYear && <BirthdayBanner year={birthdayYear} />}
      <SiteHeader />
      <div className="flex min-h-0 flex-1">
        <AppSidebar />
        {/* data-slot: the desktop app paints this column translucent (globals.css) */}
        <div data-slot="app-content" className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </SidebarProvider>
  );
}
