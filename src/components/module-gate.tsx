"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { toast } from "sonner";
import { Database, Lock } from "lucide-react";
import { ServerUnreachable } from "@/components/auth/auth-unavailable";
import { EmptyState } from "@/components/empty-state";
import { useSession } from "@/hooks/auth/use-session";
import { ensureDemoSeed } from "@/lib/demo";
import { getBrowserStorage, getBrowserStore, isBrowserStoragePersistent, runExclusive } from "@/lib/data/local";
import { IS_DEMO, useResolvedDataSource } from "@/lib/data/mode";
import { shouldReloadAfterSeed } from "@/lib/data/storage";
import { availableModules, moduleForPath } from "@/lib/modules";

// Shared across effect runs so React's double effect call cannot seed twice.
let demoSeed: Promise<boolean> | null = null;

export function ModuleGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const source = useResolvedDataSource();
  const { user, error: sessionError, mutate: retrySession } = useSession();
  // In the demo nothing renders until the seed settles, so no request runs before the data exists.
  const [seedSettled, setSeedSettled] = useState(!IS_DEMO);

  useEffect(() => {
    if (!IS_DEMO) return;
    const store = getBrowserStore();
    demoSeed ??= runExclusive(() => ensureDemoSeed(store, getBrowserStorage()));
    demoSeed
      .then((seeded) => {
        if (shouldReloadAfterSeed(seeded, isBrowserStoragePersistent())) window.location.reload();
        else setSeedSettled(true);
      })
      .catch((error) => {
        console.error(error);
        toast.error("Could not load sample data");
        setSeedSettled(true);
      });
  }, []);

  if (source === null || !seedSettled) return null;

  const current = moduleForPath(pathname);
  if (!current || availableModules(source, user?.role).includes(current)) return <>{children}</>;

  if (source === "browser") {
    return (
      <EmptyState
        icon={Database}
        title="Not available in browser data mode"
        description="This module only works with My data for now."
      />
    );
  }
  // A module for admins: wait for the session rather than flash the page or the refusal
  if (sessionError) return <ServerUnreachable onRetry={() => void retrySession()} />;
  if (user === undefined) return null;
  return (
    <EmptyState
      icon={Lock}
      title="Admins only"
      description="Sign in with an admin account to use this module."
    />
  );
}
