// Helpers every auth route and serve() share: a no-store JSON response and the route guard.
import { NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { serverGuard } from "@/lib/data/dispatch";
import { readSessionCookie } from "./cookie";
import { sessionProblem, type Need, type Session } from "./guard-rules";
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
