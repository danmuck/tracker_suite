"use client";

import { useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { AuthUnavailable, ServerUnreachable } from "@/components/auth/auth-unavailable";
import { EventsCard } from "@/components/auth/events-card";
import { InvitesCard } from "@/components/auth/invites-card";
import { PasswordCard } from "@/components/auth/password-card";
import { PeopleCard } from "@/components/auth/people-card";
import { ReauthProvider } from "@/components/auth/reauth-dialog";
import { RecoveryCodesCard } from "@/components/auth/recovery-codes-card";
import { SessionsCard } from "@/components/auth/sessions-card";
import { useSession } from "@/hooks/auth/use-session";
import { IS_DEMO } from "@/lib/data/mode";

function Account() {
  const { user, error, mutate } = useSession();

  useEffect(() => {
    // Replace, not push: Back must not return to a page that only redirects again
    if (user === null) window.location.replace("/login?next=" + encodeURIComponent("/account"));
  }, [user]);

  // An error matters only before anything has loaded: a failed revalidation (say on refocus) keeps
  // the person and must never unmount a card showing new recovery codes or a one-time link.
  if (!user) {
    if (error) return <ServerUnreachable onRetry={() => void mutate()} />;
    return <Skeleton className="h-96 w-full" />;
  }

  const isAdmin = user.role === "admin";
  return (
    <ReauthProvider>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Account</h1>
          <p className="text-muted-foreground text-sm">
            {user.name}, {user.email}
          </p>
        </div>
        <PasswordCard email={user.email} />
        <RecoveryCodesCard />
        <SessionsCard />
        {isAdmin && (
          <>
            <PeopleCard selfId={user.id} />
            <InvitesCard />
            <EventsCard />
          </>
        )}
      </div>
    </ReauthProvider>
  );
}

export default function AccountPage() {
  return (
    <div data-wide>
      {IS_DEMO ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Account</CardTitle>
          </CardHeader>
          <CardContent>
            <AuthUnavailable />
          </CardContent>
        </Card>
      ) : (
        <Account />
      )}
    </div>
  );
}
