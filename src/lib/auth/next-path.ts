// Where to go after sign-in: only a path on this site, never another address.
const FALLBACK = "/dashboard";

export function safeNextPath(next: string | null | undefined): string {
  if (!next) return FALLBACK;
  if (!next.startsWith("/") || next.startsWith("//")) return FALLBACK;
  if (next.includes("\\")) return FALLBACK;
  if (/[\u0000-\u001f\u007f]/.test(next)) return FALLBACK;
  return next;
}

/** The header's Sign in link: back to the current page afterwards, except from home or the sign-in page. */
export function signInHref(pathname: string, search: string): string {
  if (pathname === "/" || pathname === "/login") return "/login";
  return "/login?next=" + encodeURIComponent(pathname + search);
}
