"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthUnavailable, ServerUnreachable } from "@/components/auth/auth-unavailable";
import { SignInForm } from "@/components/auth/sign-in-form";
import { goTo } from "@/components/auth/go-to";
import { useSession } from "@/hooks/auth/use-session";
import { IS_DEMO } from "@/lib/data/mode";
import { safeNextPath } from "@/lib/auth/next-path";

function SignIn() {
  const next = safeNextPath(useSearchParams().get("next"));
  const { user, error, mutate } = useSession();

  useEffect(() => {
    if (user) goTo(next);
  }, [user, next]);

  // Only before the session has ever loaded: a failed revalidation keeps what is on screen
  if (user === undefined && error) return <ServerUnreachable onRetry={() => mutate()} />;
  if (user !== null) return <Skeleton className="h-64 w-full" />;
  return <SignInForm next={next} />;
}

export default function SignInPage() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Sign in</CardTitle>
      </CardHeader>
      <CardContent>
        {IS_DEMO ? (
          <AuthUnavailable />
        ) : (
          <Suspense fallback={<Skeleton className="h-64 w-full" />}>
            <SignIn />
          </Suspense>
        )}
      </CardContent>
    </Card>
  );
}
