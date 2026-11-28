"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

interface RecoveryCodesPanelProps {
  codes: string[];
  onContinue: () => void;
}

/** Shows new recovery codes once. They live in this component's props only. */
export function RecoveryCodesPanel({ codes, onContinue }: RecoveryCodesPanelProps) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard access: the codes are still on screen to write down.
    }
  }

  return (
    <section aria-labelledby="recovery-codes-heading" className="space-y-4">
      <h2 id="recovery-codes-heading" className="font-semibold">Recovery codes</h2>
      <p className="text-sm font-medium">These codes are shown only once.</p>
      <p className="text-muted-foreground text-sm">
        Each one can be used once to set a new password if you forget yours. Keep them somewhere safe.
      </p>
      <ul aria-labelledby="recovery-codes-heading" className="bg-muted grid grid-cols-2 gap-x-4 gap-y-1 rounded-md p-3 font-mono text-sm">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <Button type="button" variant="outline" size="sm" onClick={copy}>
        {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
        {copied ? "Copied" : "Copy"}
      </Button>
      <div className="flex items-center gap-2">
        <Checkbox id="codes-saved" checked={saved} onCheckedChange={(v) => setSaved(v === true)} />
        <Label htmlFor="codes-saved">I saved these</Label>
      </div>
      <Button type="button" className="w-full" disabled={!saved} onClick={onContinue}>
        Continue
      </Button>
    </section>
  );
}
