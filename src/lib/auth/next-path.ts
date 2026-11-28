// Where to go after sign-in: only a path on this site, never another address.
const FALLBACK = "/dashboard";

export function safeNextPath(next: string | null | undefined): string {
  if (!next) return FALLBACK;
  if (!next.startsWith("/") || next.startsWith("//")) return FALLBACK;
  if (next.includes("\\")) return FALLBACK;
  if (/[\u0000-\u001f\u007f]/.test(next)) return FALLBACK;
  return next;
}
