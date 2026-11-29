"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { recoverWithCode } from "@/hooks/auth/use-account";
import { passwordProblem } from "@/lib/auth/password-rules";
import { failureMessage } from "@/components/auth/go-to";

export function RecoverForm({ onRecovered }: { onRecovered: (codes: string[]) => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const problem = password ? passwordProblem(password, { email }) : null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !code.trim()) {
      setError("Enter your email and a recovery code");
      return;
    }
    const bad = passwordProblem(password, { email });
    if (bad) {
      setError(bad);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { codes } = await recoverWithCode({ email: email.trim(), code: code.trim(), password });
      onRecovered(codes);
    } catch (err) {
      setError(failureMessage(err));
      setLoading(false);
    }
  }

  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <Label htmlFor="email">Email</Label>
        <Input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} disabled={loading} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="code">Recovery code</Label>
        <Input
          id="code"
          autoComplete="off"
          spellCheck={false}
          className="font-mono"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          disabled={loading}
        />
      </div>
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
      {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
      <Button type="submit" className="w-full" disabled={loading}>
        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Set new password
      </Button>
    </form>
  );
}
