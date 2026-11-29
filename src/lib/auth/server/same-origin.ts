// Refuses state-changing requests another website could make a browser send. The session cookie is
// SameSite=Lax, and this is the second layer: a request must come from this app's own origin.
type HeaderSource = { get(name: string): string | null };

const FORBIDDEN = "Refused: this request did not come from this app";

export function sameOriginProblem(
  headers: HeaderSource,
  options: { body: boolean; hasSessionCookie: boolean },
): { status: 403 | 415; error: string } | null {
  const refuse = { status: 403 as const, error: FORBIDDEN };

  const site = headers.get("sec-fetch-site");
  if (site !== null && site.trim().toLowerCase() !== "same-origin") return refuse;

  const origin = headers.get("origin");
  if (origin !== null) {
    const host = headers.get("host")?.trim().toLowerCase();
    let originHost: string | null = null;
    try {
      originHost = new URL(origin).host.toLowerCase();
    } catch {
      // "null" and anything else that is not a URL
    }
    if (!host || originHost === null || originHost !== host) return refuse;
  }

  // Neither header: not a browser fetch we can vouch for. Without a session cookie there is
  // nothing to ride on; with one, refuse.
  if (site === null && origin === null && options.hasSessionCookie) return refuse;

  if (options.body) {
    const mediaType = (headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (mediaType !== "application/json") {
      return { status: 415, error: "Content-Type must be application/json" };
    }
  }
  return null;
}
