"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { OneTimeLinkDialog, oneTimeLink } from "@/components/auth/one-time-link-dialog";
import { actionFailure, useReauth } from "@/components/auth/reauth-dialog";
import { failureMessage } from "@/components/auth/go-to";
import { createReset, disablePerson, enablePerson, usePeople } from "@/hooks/auth/use-account";
import type { Person } from "@/types/auth/api";

export function PeopleCard({ selfId }: { selfId: string }) {
  const { withReauth } = useReauth();
  const { people, isLoading, error, mutate } = usePeople();
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // The reset link, kept only while its dialog is open.
  const [link, setLink] = useState<string | null>(null);

  async function run(person: Person, call: () => Promise<unknown>) {
    setBusy(person.id);
    setActionError(null);
    try {
      await withReauth(call);
      await mutate();
    } catch (err) {
      setActionError(actionFailure(err));
    } finally {
      setBusy(null);
    }
  }

  function toggle(person: Person) {
    if (person.disabledAt) return run(person, () => enablePerson(person.id));
    if (!window.confirm(`Disable ${person.name}? They are signed out everywhere.`)) return;
    return run(person, () => disablePerson(person.id));
  }

  function resetLink(person: Person) {
    return run(person, async () => {
      const { token } = await createReset(person.id);
      setLink(oneTimeLink("reset", token));
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>People</CardTitle>
        <CardDescription>Everyone with an account.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error ? (
          <p role="alert" className="text-destructive text-sm">{failureMessage(error)}</p>
        ) : isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <ul className="divide-y">
            {people.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium">{p.name}</p>
                  <p className="text-muted-foreground truncate text-xs">{p.email}</p>
                </div>
                {p.role === "admin" && <Badge variant="secondary">Admin</Badge>}
                {p.disabledAt && <Badge variant="outline">Disabled</Badge>}
                {p.id !== selfId && (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => resetLink(p)}
                      disabled={busy !== null || Boolean(p.disabledAt)}
                    >
                      Create reset link
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => toggle(p)} disabled={busy !== null}>
                      {p.disabledAt ? "Enable" : "Disable"}
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
        {actionError && <p role="alert" className="text-destructive text-sm">{actionError}</p>}
      </CardContent>
      <OneTimeLinkDialog
        title="Reset link"
        description="Send this link to the person. It lets them set a new password within the next hour."
        link={link}
        onClose={() => setLink(null)}
      />
    </Card>
  );
}
