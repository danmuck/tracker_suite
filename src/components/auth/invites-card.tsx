"use client";

import { useState } from "react";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { OneTimeLinkDialog, oneTimeLink } from "@/components/auth/one-time-link-dialog";
import { actionFailure, useReauth } from "@/components/auth/reauth-dialog";
import { failureMessage } from "@/components/auth/go-to";
import { createInvite, deleteInvite, useInvites } from "@/hooks/auth/use-account";

export function InvitesCard() {
  const { withReauth } = useReauth();
  const { invites, isLoading, error, mutate } = useInvites();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  // The invite link, kept only while its dialog is open.
  const [link, setLink] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !name.trim()) {
      setFormError("Enter a name and an email");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const { token } = await withReauth(() => createInvite({ email: email.trim(), name: name.trim() }));
      setLink(oneTimeLink("invite", token));
      setEmail("");
      setName("");
      await mutate();
    } catch (err) {
      setFormError(actionFailure(err));
    } finally {
      setSaving(false);
    }
  }

  async function revoke(inviteId: string) {
    setRevoking(inviteId);
    setListError(null);
    try {
      await withReauth(() => deleteInvite(inviteId));
      await mutate();
    } catch (err) {
      setListError(actionFailure(err));
    } finally {
      setRevoking(null);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invites</CardTitle>
        <CardDescription>An invite link lets one person create an account within 72 hours.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form method="post" onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <div className="space-y-1">
            <Label htmlFor="invite-name">Name</Label>
            <Input id="invite-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} disabled={saving} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="invite-email">Email</Label>
            <Input
              id="invite-email"
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={saving}
            />
          </div>
          <Button type="submit" disabled={saving}>
            {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Invite
          </Button>
        </form>
        {formError && <p role="alert" className="text-destructive text-sm">{formError}</p>}

        {error ? (
          <p role="alert" className="text-destructive text-sm">{failureMessage(error)}</p>
        ) : isLoading ? (
          <Skeleton className="h-12 w-full" />
        ) : invites.length === 0 ? (
          <p className="text-muted-foreground text-sm">No open invites.</p>
        ) : (
          <ul className="divide-y">
            {invites.map((invite) => (
              <li key={invite.id} className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1 text-sm">
                  <p className="truncate font-medium">{invite.name}</p>
                  <p className="text-muted-foreground truncate text-xs">
                    {invite.email}, expires {format(new Date(invite.expiresAt), "MMM d, yyyy, h:mm a")}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => revoke(invite.id)}
                  disabled={revoking !== null}
                >
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
        )}
        {listError && <p role="alert" className="text-destructive text-sm">{listError}</p>}
      </CardContent>
      <OneTimeLinkDialog
        title="Invite link"
        description="Send this link to the person you invited. It lets them create an account."
        link={link}
        onClose={() => setLink(null)}
      />
    </Card>
  );
}
