"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NewPasswordForm } from "@/components/auth/new-password-form";
import { ReauthCancelled, useReauth } from "@/components/auth/reauth-dialog";
import { changePassword, useSessions } from "@/hooks/auth/use-account";

export function PasswordCard({ email }: { email: string }) {
  const { withReauth } = useReauth();
  // The other sessions end with the change, so the list below is redrawn.
  const { mutate: refreshSessions } = useSessions();
  const [currentPassword, setCurrentPassword] = useState("");
  // A new key draws a fresh, empty form after a change.
  const [formKey, setFormKey] = useState(0);
  const [saving, setSaving] = useState(false);

  async function submit(password: string) {
    setSaving(true);
    try {
      await withReauth(() => changePassword({ currentPassword, password }));
    } catch (err) {
      if (err instanceof ReauthCancelled) return;
      throw err;
    } finally {
      setSaving(false);
    }
    setCurrentPassword("");
    setFormKey((k) => k + 1);
    toast.success("Password changed. Your other sessions were ended.");
    void refreshSessions();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Password</CardTitle>
        <CardDescription>Changing it ends every other session.</CardDescription>
      </CardHeader>
      <CardContent>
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
      </CardContent>
    </Card>
  );
}
