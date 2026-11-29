"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/** The address of an invite or reset link. The token goes in the fragment, which is never sent to a server. */
export function oneTimeLink(page: "invite" | "reset", token: string): string {
  return `${window.location.origin}/${page}#${token}`;
}

interface OneTimeLinkDialogProps {
  title: string;
  description: string;
  /** The link, or null when the dialog is closed. The owner drops it on close. */
  link: string | null;
  onClose: () => void;
}

/** Shows an invite or reset link once, with a Copy button. */
export function OneTimeLinkDialog({ title, description, link, onClose }: OneTimeLinkDialogProps) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard access: the link is selectable in the field.
    }
  }

  return (
    <Dialog
      open={link !== null}
      onOpenChange={(open) => {
        if (open) return;
        setCopied(false);
        onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="one-time-link">Link</Label>
          <Input id="one-time-link" readOnly value={link ?? ""} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
        </div>
        <p className="text-sm font-medium">This link cannot be shown again.</p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={copy}>
            {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}
            {copied ? "Copied" : "Copy"}
          </Button>
          <Button type="button" onClick={() => { setCopied(false); onClose(); }}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
