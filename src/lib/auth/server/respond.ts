// Helpers every auth route and serve() share: a no-store JSON response and the route guard.
import { NextResponse } from "next/server";
import type { ZodType } from "zod";
import { connectDB } from "@/lib/db";
import { serverGuard } from "@/lib/data/dispatch";
import { readSessionCookie } from "./cookie";
import { sessionProblem, type Need, type Session } from "./guard-rules";
import { HashBusyError } from "./hash-gate";
import { sameOriginProblem } from "./same-origin";
import { readSession } from "./sessions";

export function json(body: unknown, status = 200, headers?: HeadersInit): NextResponse {
  const response = NextResponse.json(body, { status, headers });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/**
 * Runs, in order: the demo refusal, the same-origin check (not for GET), the database connection,
 * the session lookup, then the session, admin and recent sign-in requirements. Returns the session
 * (null when none was needed and none was found) or the refusal to send.
 */
export async function guard(request: Request, need: Need): Promise<{ session: Session | null } | NextResponse> {
  const demo = serverGuard(process.env.NEXT_PUBLIC_DEMO === "1");
  if (demo) return json(demo.body, demo.status);

  if (request.method !== "GET") {
    const problem = sameOriginProblem(request.headers, {
      body: need.body === true,
      hasSessionCookie: readSessionCookie(request.headers.get("cookie")) !== null,
    });
    if (problem) return json({ error: problem.error }, problem.status);
  }

  const now = new Date();
  let session: Session | null;
  try {
    await connectDB();
    session = await readSession(request, now);
  } catch (error) {
    console.error(`auth guard failed: ${error instanceof Error ? error.name : "unknown"}`);
    return json({ error: "Something went wrong" }, 500);
  }
  const refusal = sessionProblem(session, need, now);
  if (refusal) return json(refusal.body, refusal.status);
  return { session };
}

/** The JSON body parsed with a schema: its data, or the 400 to send (first issue's message). */
export async function parseBody<T>(request: Request, schema: ZodType<T>): Promise<{ data: T } | NextResponse> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, 400);
  return { data: parsed.data };
}

/** The 429 for a throttled attempt. */
export function throttled(retryAfterSeconds: number): NextResponse {
  return json({ error: "Too many attempts. Try again later." }, 429, { "Retry-After": String(retryAfterSeconds) });
}

/** The one 401 for every sign-in or reauth failure: unknown email, wrong password, disabled. */
export function credentialsRefused(): NextResponse {
  return json({ error: "Email or password is incorrect" }, 401);
}

/** An account operation that did not succeed: the 429 when throttled, otherwise its refusal as `{ error }`. */
export function notDone(
  result: { kind: "throttled"; retryAfterSeconds: number } | { kind: "refused"; status: number; error: string },
): NextResponse {
  if (result.kind === "throttled") return throttled(result.retryAfterSeconds);
  return json({ error: result.error }, result.status);
}

/**
 * The answer for an error a route did not expect: 503 with Retry-After 2 when the password hash
 * gate was full (the throttle attempt was already given back), otherwise the 500; the cause is
 * not echoed.
 */
export function failed(error: unknown): NextResponse {
  if (error instanceof HashBusyError) {
    return json({ error: "Busy. Try again in a moment." }, 503, { "Retry-After": "2" });
  }
  console.error(`auth route failed: ${error instanceof Error ? error.name : "unknown"}`);
  return json({ error: "Something went wrong" }, 500);
}
