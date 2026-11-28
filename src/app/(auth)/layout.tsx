import Link from "next/link";
import { Wordmark } from "@/components/brand/wordmark";

// The nav bar (with the theme toggle) comes from AppShell in the root layout.
// A page that marks itself `data-wide` (the account page) gets a wider column.
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 has-[[data-wide]]:max-w-3xl flex-col justify-center gap-6 px-4 py-12">
      <Link href="/" aria-label="Home" className="self-center text-2xl">
        <Wordmark />
      </Link>
      {children}
    </main>
  );
}
