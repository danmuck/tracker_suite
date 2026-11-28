"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthUnavailable } from "@/components/auth/auth-unavailable";
import { RecoverForm } from "@/components/auth/recover-form";
import { RecoveryCodesPanel } from "@/components/auth/recovery-codes-panel";
import { goTo } from "@/components/auth/go-to";
import { IS_DEMO } from "@/lib/data/mode";

const noopSubscribe = () => () => {};

export default function RecoverPage() {
  const [codes, setCodes] = useState<string[] | null>(null);
  // The form is drawn only once the page runs in the browser: a submit before then would be a
  // native one, and must never be able to carry the email, code or password anywhere.
  const hydrated = useSyncExternalStore(noopSubscribe, () => true, () => false);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Recover your account</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {IS_DEMO ? (
          <AuthUnavailable />
        ) : !hydrated ? (
          <Skeleton className="h-64 w-full" />
        ) : codes ? (
          <RecoveryCodesPanel codes={codes} onContinue={() => goTo("/login")} />
        ) : (
          <>
            <RecoverForm onRecovered={setCodes} />
            <p className="text-center text-sm">
              <Link href="/login" className="text-muted-foreground hover:text-foreground underline">
                Back to sign in
              </Link>
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
