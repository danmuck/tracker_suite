"use client";

import { format } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { failureMessage } from "@/components/auth/go-to";
import { useAuthEvents } from "@/hooks/auth/use-account";

/** "sign_in_failed" reads as "Sign in failed". */
const kindLabel = (kind: string) => {
  const words = kind.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export function EventsCard() {
  const { events, isLoading, error } = useAuthEvents();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent activity</CardTitle>
        <CardDescription>Sign-ins, invites and account changes, newest first.</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <p role="alert" className="text-destructive text-sm">{failureMessage(error)}</p>
        ) : isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : events.length === 0 ? (
          <p className="text-muted-foreground text-sm">Nothing yet.</p>
        ) : (
          <ul className="max-h-96 divide-y overflow-y-auto">
            {events.map((event, i) => (
              <li key={`${event.at}-${i}`} className="flex items-baseline gap-3 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate">
                  {kindLabel(event.kind)}
                  {event.email && <span className="text-muted-foreground">, {event.email}</span>}
                </span>
                <span className="text-muted-foreground shrink-0 text-xs" title={event.address}>
                  {format(new Date(event.at), "MMM d, h:mm a")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
