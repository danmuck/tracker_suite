"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { passwordProblem } from "@/lib/auth/password-rules";
import { failureMessage } from "@/components/auth/go-to";

interface NewPasswordFormProps {
  submitLabel: string;
  /** Used only to refuse a password that contains the first part of the email address. */
  email?: string;
  /** Fields shown above the new password, such as the current password */
  leading?: React.ReactNode;
  /** What is wrong with the leading fields, checked on submit before anything else */
  leadingProblem?: () => string | null;
  onSubmit: (password: string) => Promise<void>;
}

export function NewPasswordForm({ submitLabel, email, leading, leadingProblem, onSubmit }: NewPasswordFormProps) {
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = password ? passwordProblem(password, { email }) : null;
  const mismatch = repeat !== "" && repeat !== password;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const leadingError = leadingProblem?.() ?? null;
    if (leadingError) {
      setError(leadingError);
      return;
    }
    if (passwordProblem(password, { email }) || password !== repeat) {
      setError(passwordProblem(password, { email }) ?? "The two passwords do not match");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await onSubmit(password);
    } catch (err) {
      setError(failureMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-4">
      {leading}
      <div className="space-y-1">
        <Label htmlFor="new-password">New password</Label>
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={problem ? true : undefined}
          disabled={loading}
        />
        {problem && <p className="text-destructive text-xs">{problem}</p>}
      </div>
      <div className="space-y-1">
        <Label htmlFor="repeat-password">Repeat password</Label>
        <Input
          id="repeat-password"
          type="password"
          autoComplete="new-password"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          aria-invalid={mismatch ? true : undefined}
          disabled={loading}
        />
        {mismatch && <p className="text-destructive text-xs">The two passwords do not match</p>}
      </div>
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {submitLabel}
      </Button>
    </form>
  );
}
