"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthUnavailable, InvalidLink } from "@/components/auth/auth-unavailable";
import { NewPasswordForm } from "@/components/auth/new-password-form";
import { RecoveryCodesPanel } from "@/components/auth/recovery-codes-panel";
import { goTo, isInvalidLink } from "@/components/auth/go-to";
import { useFragmentToken } from "@/components/auth/use-fragment-token";
import { acceptInvite } from "@/hooks/auth/use-account";
import { IS_DEMO } from "@/lib/data/mode";

function Body() {
  const token = useFragmentToken();
  const [codes, setCodes] = useState<string[] | null>(null);
  const [invalid, setInvalid] = useState(false);

  if (codes) return <RecoveryCodesPanel codes={codes} onContinue={() => goTo("/dashboard")} />;
  if (token === undefined) return <Skeleton className="h-48 w-full" />;
  if (token === null || invalid) return <InvalidLink />;
  return (
    <NewPasswordForm
      submitLabel="Create account"
      onSubmit={async (password) => {
        try {
          const result = await acceptInvite({ token, password });
          setCodes(result.codes);
        } catch (err) {
          // A used, unknown or expired link: the form cannot succeed, so replace it
          if (!isInvalidLink(err)) throw err;
          setInvalid(true);
        }
      }}
    />
  );
}

export default function InvitePage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Set up your account</CardTitle>
      </CardHeader>
      <CardContent>{IS_DEMO ? <AuthUnavailable /> : <Body />}</CardContent>
    </Card>
  );
}
