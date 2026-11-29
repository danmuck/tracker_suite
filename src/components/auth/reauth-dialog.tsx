"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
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
import { reauth } from "@/hooks/auth/use-account";
import { RequestError } from "@/lib/data/request-error";
import { failureMessage, goTo, isSignedOut } from "@/components/auth/go-to";
import { signInHref } from "@/lib/auth/next-path";

/** Thrown by `withReauth` when the person closes the password dialog instead of confirming. */
export class ReauthCancelled extends Error {
  constructor() {
    super("Cancelled");
  }
}

/**
 * The message for a failed account call, or null when there is nothing to show: the person
 * cancelled the password dialog, or the session is gone and the page is on its way to sign-in
 * (back to /account afterwards).
 */
export function actionFailure(err: unknown): string | null {
  if (err instanceof ReauthCancelled) return null;
  if (isSignedOut(err)) {
    goTo(signInHref("/account", ""));
    return null;
  }
  return failureMessage(err);
}

type WithReauth = <T>(call: () => Promise<T>) => Promise<T>;

const ReauthContext = createContext<WithReauth | null>(null);

const needsReauth = (err: unknown) => err instanceof RequestError && err.code === "reauth";

interface Pending {
  promise: Promise<void>;
  resolve: () => void;
  reject: (err: Error) => void;
}

/**
 * Runs account and admin calls so that one refused for an old sign-in ("reauth") asks for the
 * password, confirms it, and runs the call once more. A second refusal, or a closed dialog, rejects.
 */
export function ReauthProvider({ children }: { children: React.ReactNode }) {
  const pending = useRef<Pending | null>(null);
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Several calls refused at once share one dialog.
  const ask = useCallback((): Promise<void> => {
    if (!pending.current) {
      let resolve!: () => void;
      let reject!: (err: Error) => void;
      const promise = new Promise<void>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      pending.current = { promise, resolve, reject };
      setError(null);
      setOpen(true);
    }
    return pending.current.promise;
  }, []);

  const close = useCallback((confirmed: boolean) => {
    const current = pending.current;
    pending.current = null;
    setOpen(false);
    setPassword("");
    setError(null);
    setLoading(false);
    if (confirmed) current?.resolve();
    else current?.reject(new ReauthCancelled());
  }, []);

  const withReauth = useCallback<WithReauth>(
    async (call) => {
      try {
        return await call();
      } catch (err) {
        if (!needsReauth(err)) throw err;
      }
      await ask();
      return call();
    },
    [ask],
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!password) {
      setError("Enter your password");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await reauth(password);
      close(true);
    } catch (err) {
      setError(failureMessage(err));
      setLoading(false);
    }
  }

  return (
    <ReauthContext.Provider value={withReauth}>
      {children}
      <Dialog open={open} onOpenChange={(next) => !next && close(false)}>
        <DialogContent>
          <form method="post" onSubmit={handleSubmit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>Confirm your password</DialogTitle>
              <DialogDescription>For your safety, confirm your password to continue.</DialogDescription>
            </DialogHeader>
            <div className="space-y-1">
              <Label htmlFor="reauth-password">Password</Label>
              <Input
                id="reauth-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                autoFocus
              />
            </div>
            {error && <p role="alert" className="text-destructive text-sm">{error}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => close(false)} disabled={loading}>
                Cancel
              </Button>
              <Button type="submit" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Confirm
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </ReauthContext.Provider>
  );
}

/** `withReauth(call)` from the nearest ReauthProvider. */
export function useReauth(): { withReauth: WithReauth } {
  const withReauth = useContext(ReauthContext);
  if (!withReauth) throw new Error("useReauth must be used inside ReauthProvider");
  return { withReauth };
}
