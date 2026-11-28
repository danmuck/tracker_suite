import { localRequest } from "@/lib/data/local";
import { getDataSource } from "@/lib/data/mode";
import { RequestError } from "@/lib/data/request-error";

let redirecting = false;

/** Lets a test start again after a redirect was recorded. */
export function resetSignInRedirect(): void {
  redirecting = false;
}

// A 401 from the server means there is no session: go to the sign-in page, once, and come back.
// Never for the auth routes themselves (a wrong password is also a 401) or on /login itself.
function redirectToSignIn(url: string): void {
  if (typeof window === "undefined" || redirecting) return;
  if (getDataSource() !== "server") return;
  if (url.split(/[?#]/)[0].startsWith("/api/auth/")) return;
  const { pathname, search } = window.location;
  if (pathname === "/login") return;
  redirecting = true;
  const target = "/login?next=" + encodeURIComponent(pathname + search);
  // A full page load, not a client navigation: it also drops every cached answer from the signed-out state.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination
  window.location.href = target;
}

async function failure(res: Response, url: string): Promise<RequestError> {
  const body = await res.json().catch(() => ({}));
  const message = typeof body?.error === "string" && body.error ? body.error : `Request failed: ${res.status}`;
  const err = new RequestError(message, res.status, typeof body?.code === "string" ? body.code : undefined);
  const wait = Number(res.headers.get("Retry-After"));
  if (res.headers.get("Retry-After") && Number.isFinite(wait) && wait >= 0) err.retryAfterSeconds = wait;
  if (res.status === 401) redirectToSignIn(url);
  return err;
}

/** GET through `fetch`, whatever the data source (account and session routes live on the server). */
export async function serverFetcher(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw await failure(res, url);
  return res.json();
}

/** A request through `fetch`, whatever the data source. */
export async function serverSend<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw await failure(res, url);
  return res.json();
}

export const fetcher = (url: string) => {
  if (getDataSource() === "browser") return localRequest("GET", url);
  return serverFetcher(url);
};

export async function send<T = unknown>(url: string, method: string, body?: unknown): Promise<T> {
  if (getDataSource() === "browser") return localRequest<T>(method, url, body);
  return serverSend<T>(url, method, body);
}
