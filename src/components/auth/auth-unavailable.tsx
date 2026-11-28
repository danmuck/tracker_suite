import { Button } from "@/components/ui/button";

export function AuthUnavailable() {
  return (
    <p className="text-muted-foreground text-center text-sm">Accounts are not available in the demo</p>
  );
}

/** Shown when the session could not be read: the server is down or unreachable. */
export function ServerUnreachable({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="space-y-3 text-center">
      <p role="alert" className="text-sm">Could not reach the server. Try again.</p>
      <Button variant="outline" onClick={onRetry}>Try again</Button>
    </div>
  );
}

/** Shown when an invite or reset link has no token in it. */
export function InvalidLink() {
  return (
    <p role="alert" className="text-center text-sm">
      This link is not valid or has expired
    </p>
  );
}
