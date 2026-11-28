// The error a request throws when it got an answer with an error status: from the server over
// HTTP (src/hooks/request.ts) or from a route handler in browser data mode (dispatch.ts unwrap).
// A network failure is not one. Pure: no framework, browser or server imports.

export class RequestError extends Error {
  status: number;
  /** A machine-readable reason from the answer body, e.g. "reauth" on a 403. */
  code?: string;
  /** From a 429's Retry-After header: how many seconds to wait. */
  retryAfterSeconds?: number;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    if (code !== undefined) this.code = code;
  }
}
