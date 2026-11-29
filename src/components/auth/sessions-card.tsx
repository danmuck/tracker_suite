"use client";

import { useState } from "react";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { actionFailure, useReauth } from "@/components/auth/reauth-dialog";
import { failureMessage } from "@/components/auth/go-to";
import { endSession, useSessions } from "@/hooks/auth/use-account";

export function SessionsCard() {
  const { withReauth } = useReauth();
  const { sessions, isLoading, error, mutate } = useSessions();
  const [ending, setEnding] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function end(sessionId: string) {
    setEnding(sessionId);
    setActionError(null);
    try {
      await withReauth(() => endSession(sessionId));
      await mutate();
    } catch (err) {
      setActionError(actionFailure(err));
    } finally {
      setEnding(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sessions</CardTitle>
        <CardDescription>Where you are signed in.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <p role="alert" className="text-destructive text-sm">{failureMessage(error)}</p>
        ) : isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <ul className="divide-y">
            {sessions.map((s) => (
              <li key={s.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate" title={s.userAgent}>{s.userAgent ?? "Unknown browser"}</p>
                  <p className="text-muted-foreground text-xs">
                    Last used {format(new Date(s.lastUsedAt), "MMM d, yyyy, h:mm a")}
                    {s.address ? ` from ${s.address}` : ""}
                  </p>
                </div>
                {s.current ? (
                  <Badge variant="secondary">This session</Badge>
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={() => end(s.id)} disabled={ending !== null}>
                    End
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {actionError && <p role="alert" className="text-destructive text-sm">{actionError}</p>}
      </CardContent>
    </Card>
  );
}
