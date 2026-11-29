// The HTTP side of the auth flows runner: one request helper over node:http (so exactly the
// headers a check names are sent, and nothing is added), a cookie jar per signed-in browser, and
// the bookkeeping the last checks read: every reply received, every session token issued, and the
// audit events the server's answers imply.

import http from "node:http";
import { performance } from "node:perf_hooks";

export const COOKIE_NAME = "ts_session";
/** The header the server under test trusts for the caller's address (AUTH_TRUSTED_PROXY_HEADER). */
export const ADDRESS_HEADER = "x-test-forwarded-for";

export const INVALID_LINK = "This link is not valid or has expired";
export const CODE_MISMATCH = "That email and code do not match";
export const CREDENTIALS_REFUSED = "Email or password is incorrect";
const WRONG_CURRENT_PASSWORD = "Current password is incorrect";

/** One browser: the session cookie it holds (`ts_session=<token>`), or null. */
export type Jar = { cookie: string | null };

export type Reply = {
  status: number;
  text: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON from the server, read by checks
  body: any;
  headers: http.IncomingHttpHeaders;
  /** Header names as sent, lowercased, sorted. */
  headerNames: string[];
  setCookies: string[];
  ms: number;
};

export type SendOptions = {
  jar?: Jar;
  /** JSON body; sent with Content-Type: application/json. */
  body?: unknown;
  /** undefined: this app's origin on every non-GET; null: no Origin header; a string: that Origin. */
  origin?: string | null;
  /** Value of the trusted address header; none when undefined. */
  addr?: string;
  /** A Cookie header used instead of the jar's (the jar is then not updated). */
  cookie?: string;
  /** Extra request headers. */
  headers?: Record<string, string>;
};

type Logged = { method: string; path: string; status: number; text: string; cacheControl: string | undefined };

const agent = new http.Agent({ keepAlive: true, maxSockets: 64 });

/**
 * The audit event a reply implies, from the route and the answer alone: a 2xx action is one event,
 * a refusal the operation itself decided (wrong password, bad link, wrong code) is one failure
 * event, and a guard refusal or a throttled attempt is none.
 */
export function impliedEvent(method: string, path: string, status: number, error: unknown): string | null {
  const p = path.split("?")[0];
  if (method === "POST") {
    if (p === "/api/auth/sign-in") return status === 200 ? "sign_in" : status === 401 && error === CREDENTIALS_REFUSED ? "sign_in_failed" : null;
    if (p === "/api/auth/reauth") return status === 401 && error === CREDENTIALS_REFUSED ? "reauth_failed" : null;
    if (p === "/api/auth/sign-out") return status === 200 ? "sign_out" : null;
    if (p === "/api/auth/invites") return status === 201 ? "invite_created" : null;
    if (p === "/api/auth/invite/accept") return status === 201 ? "invite_accepted" : status === 400 && error === INVALID_LINK ? "invite_failed" : null;
    if (p === "/api/auth/recover") return status === 200 ? "recovery" : status === 400 && error === CODE_MISMATCH ? "recovery_failed" : null;
    if (p === "/api/auth/resets") return status === 201 ? "reset_created" : null;
    if (p === "/api/auth/reset/use") return status === 200 ? "reset_used" : status === 400 && error === INVALID_LINK ? "reset_failed" : null;
    if (p === "/api/auth/password") {
      return status === 200 ? "password_changed" : status === 400 && error === WRONG_CURRENT_PASSWORD ? "password_change_failed" : null;
    }
    if (p === "/api/auth/recovery-codes") return status === 200 ? "recovery_codes_regenerated" : null;
    // The runner disables only enabled people and enables only disabled ones, so a 200 changed something.
    if (/^\/api\/auth\/users\/[^/]+\/disable$/.test(p)) return status === 200 ? "user_disabled" : null;
    if (/^\/api\/auth\/users\/[^/]+\/enable$/.test(p)) return status === 200 ? "user_enabled" : null;
  }
  if (method === "DELETE") {
    if (/^\/api\/auth\/invites\/[^/]+$/.test(p)) return status === 200 ? "invite_deleted" : null;
    if (/^\/api\/auth\/sessions\/[^/]+$/.test(p)) return status === 200 ? "session_ended" : null;
  }
  return null;
}

export class Flows {
  readonly origin: string;
  readonly log: Logged[] = [];
  /** Every session token a Set-Cookie carried. */
  readonly sessionTokens = new Set<string>();
  readonly expectedEvents = new Map<string, number>();

  constructor(base: string) {
    this.origin = new URL(base).origin;
  }

  send(method: string, path: string, options: SendOptions = {}): Promise<Reply> {
    const url = new URL(path, this.origin);
    const headers: Record<string, string> = { ...(options.headers ?? {}) };
    const payload = options.body === undefined ? undefined : JSON.stringify(options.body);
    if (payload !== undefined) {
      headers["content-type"] = "application/json";
      headers["content-length"] = String(Buffer.byteLength(payload));
    }
    const origin = options.origin === undefined ? (method === "GET" ? null : this.origin) : options.origin;
    if (origin !== null) headers.origin = origin;
    const cookie = options.cookie ?? options.jar?.cookie ?? null;
    if (cookie) headers.cookie = cookie;
    if (options.addr !== undefined) headers[ADDRESS_HEADER] = options.addr;

    return new Promise<Reply>((resolve, reject) => {
      const start = performance.now();
      const request = http.request(url, { method, headers, agent }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("error", reject);
        response.on("end", () => {
          const ms = performance.now() - start;
          const text = Buffer.concat(chunks).toString("utf8");
          let body: unknown = undefined;
          try {
            body = text === "" ? undefined : JSON.parse(text);
          } catch {
            body = undefined;
          }
          const names: string[] = [];
          for (let i = 0; i < response.rawHeaders.length; i += 2) names.push(response.rawHeaders[i].toLowerCase());
          const setCookies = response.headers["set-cookie"] ?? [];
          const reply: Reply = {
            status: response.statusCode ?? 0,
            text,
            body,
            headers: response.headers,
            headerNames: [...new Set(names)].sort(),
            setCookies,
            ms,
          };
          this.record(method, path, reply, options);
          resolve(reply);
        });
      });
      request.on("error", reject);
      if (payload !== undefined) request.write(payload);
      request.end();
    });
  }

  private record(method: string, path: string, reply: Reply, options: SendOptions): void {
    const cc = reply.headers["cache-control"];
    this.log.push({ method, path, status: reply.status, text: reply.text, cacheControl: Array.isArray(cc) ? cc.join(",") : cc });
    for (const line of reply.setCookies) {
      const pair = line.split(";")[0].trim();
      if (!pair.startsWith(`${COOKIE_NAME}=`)) continue;
      const value = pair.slice(COOKIE_NAME.length + 1);
      if (value !== "") this.sessionTokens.add(value);
      if (options.jar && options.cookie === undefined) options.jar.cookie = value === "" ? null : pair;
    }
    const error = reply.body && typeof reply.body === "object" ? (reply.body as { error?: unknown }).error : undefined;
    const kind = impliedEvent(method, path, reply.status, error);
    if (kind) this.expectedEvents.set(kind, (this.expectedEvents.get(kind) ?? 0) + 1);
  }
}

/** The token in a jar's cookie (`ts_session=<token>`). */
export function tokenOf(jar: Jar): string {
  if (!jar.cookie) throw new Error("the jar holds no session cookie");
  return jar.cookie.slice(COOKIE_NAME.length + 1);
}
