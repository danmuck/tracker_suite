"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NewPasswordForm } from "@/components/auth/new-password-form";
import { actionFailure, useReauth } from "@/components/auth/reauth-dialog";
import { RecoveryCodesPanel } from "@/components/auth/recovery-codes-panel";
import { changePassword, useSessions } from "@/hooks/auth/use-account";

export function PasswordCard({ email }: { email: string }) {
  const { withReauth } = useReauth();
  // The other sessions end with the change, so the list below is redrawn.
  const { mutate: refreshSessions } = useSessions();
  const [currentPassword, setCurrentPassword] = useState("");
  // A new key draws a fresh, empty form after a change.
  const [formKey, setFormKey] = useState(0);
  const [saving, setSaving] = useState(false);
  // The change replaces the recovery codes: the new ones live here only until Continue.
  const [codes, setCodes] = useState<string[] | null>(null);

  async function submit(password: string) {
    setSaving(true);
    let result: { codes: string[] };
    try {
      result = await withReauth(() => changePassword({ currentPassword, password }));
    } catch (err) {
      // Cancelled, or signed out (on the way to sign-in): nothing to show. Otherwise the form shows it.
      if (actionFailure(err) === null) return;
      throw err;
    } finally {
      setSaving(false);
    }
    setCurrentPassword("");
    setFormKey((k) => k + 1);
    setCodes(result.codes);
    toast.success("Password changed. Your other sessions were ended and your recovery codes replaced.");
    void refreshSessions();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Password</CardTitle>
        <CardDescription>Changing it ends every other session and replaces your recovery codes.</CardDescription>
      </CardHeader>
      <CardContent>
        {codes ? (
          <RecoveryCodesPanel codes={codes} onContinue={() => setCodes(null)} />
        ) : (
          <NewPasswordForm
            key={formKey}
            submitLabel="Change password"
            email={email}
            leadingProblem={() => (currentPassword ? null : "Enter your current password")}
            leading={
              <div className="space-y-1">
                <Label htmlFor="current-password">Current password</Label>
                <Input
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  disabled={saving}
                />
              </div>
            }
            onSubmit={submit}
          />
        )}
      </CardContent>
    </Card>
  );
}
