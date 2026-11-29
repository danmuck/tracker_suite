"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { CircleUser, LogOut, UserCog } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { failureMessage, goTo } from "@/components/auth/go-to";
import { signOut } from "@/hooks/auth/use-account";
import { useSession } from "@/hooks/auth/use-session";
import { signInHref } from "@/lib/auth/next-path";
import { IS_DEMO } from "@/lib/data/mode";
import { RequestError } from "@/lib/data/request-error";

async function handleSignOut() {
  try {
    await signOut();
  } catch (err) {
    // A 401 means the session had already ended: going home is still right.
    if (!(err instanceof RequestError && err.status === 401)) {
      toast.error("Could not sign out", { description: failureMessage(err) });
      return;
    }
  }
  goTo("/");
}

const signInClass = "text-muted-foreground hover:text-foreground text-sm transition-colors";

/** Back to this page after signing in. Reads the query, so it renders inside Suspense. */
function SignInLink({ pathname }: { pathname: string }) {
  const search = useSearchParams().toString();
  return (
    <Link href={signInHref(pathname, search ? `?${search}` : "")} className={signInClass}>
      Sign in
    </Link>
  );
}

/** The signed-in person's menu in the nav bar, or a "Sign in" link. Nothing in the demo. */
export function UserMenu() {
  const pathname = usePathname();
  const { user } = useSession();
  // Loading or unreachable: show nothing rather than guess
  if (IS_DEMO || user === undefined) return null;

  if (user === null) {
    if (pathname === "/login") return null;
    return (
      <Suspense
        fallback={
          <Link href={signInHref(pathname, "")} className={signInClass}>
            Sign in
          </Link>
        }
      >
        <SignInLink pathname={pathname} />
      </Suspense>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Account menu for ${user.name}`}>
          <CircleUser className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="font-normal">
          <p className="text-sm font-medium">{user.name}</p>
          <p className="text-muted-foreground text-xs">{user.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/account">
            <UserCog className="h-4 w-4" />
            Account
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void handleSignOut()}>
          <LogOut className="h-4 w-4" />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
