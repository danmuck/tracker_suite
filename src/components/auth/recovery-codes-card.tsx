"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { RecoveryCodesPanel } from "@/components/auth/recovery-codes-panel";
import { actionFailure, useReauth } from "@/components/auth/reauth-dialog";
import { regenerateCodes } from "@/hooks/auth/use-account";

export function RecoveryCodesCard() {
  const { withReauth } = useReauth();
  // New codes live here only until Continue.
  const [codes, setCodes] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function regenerate() {
    if (!window.confirm("Create new recovery codes? Your current codes stop working.")) return;
    setLoading(true);
    setError(null);
    try {
      const result = await withReauth(regenerateCodes);
      setCodes(result.codes);
    } catch (err) {
      setError(actionFailure(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Recovery codes</CardTitle>
        <CardDescription>Use one to set a new password if you forget yours.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {codes ? (
          <RecoveryCodesPanel codes={codes} onContinue={() => setCodes(null)} />
        ) : (
          <>
            <Button type="button" variant="outline" onClick={regenerate} disabled={loading}>
              {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Create new codes
            </Button>
            {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
