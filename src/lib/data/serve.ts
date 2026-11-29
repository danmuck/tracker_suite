// Adapts a RouteDef to a Next route handler backed by MongoDB. Server-only.
//
// Every module route needs a session, and its handler sees only that person's records: the store it
// gets is mongoStore wrapped by scopedStore for the session's user.

import { NextResponse } from "next/server";
import { readSessionCookie } from "@/lib/auth/server/cookie";
import { sameOriginProblem } from "@/lib/auth/server/same-origin";
import { readSession } from "@/lib/auth/server/sessions";
import { connectDB } from "@/lib/db";
import { fail, type ApiResult, type Method } from "./api";
import { allRoutes } from "./all-routes";
import { serverGuard } from "./dispatch";
import { mongoStore } from "./mongo-store";
import { scopedStore } from "./scoped-store";
import { ConflictError } from "./store";

type RouteContext = { params: Promise<Record<string, string>> };

/** Every answer is one person's data (or a refusal): never cached, by the browser or anything between. */
function answer(body: unknown, status: number): NextResponse {
  const response = NextResponse.json(body, { status });
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/** A refusal sent before the handler runs (401, 403, 415). */
function refuse(status: number, error: string): NextResponse {
  return answer({ error }, status);
}

/** A body is declared when the request names a Content-Type or a non-zero Content-Length. */
function declaresBody(headers: Headers): boolean {
  const length = headers.get("content-length");
  return headers.get("content-type") !== null || (length !== null && length.trim() !== "0");
}

async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

export function serve(method: Method, path: string) {
  const route = allRoutes.find((r) => r.method === method && r.path === path);
  if (!route) throw new Error(`No route defined for ${method} ${path}`);

  return async (request: Request, ctx: RouteContext): Promise<Response> => {
    const respond = (result: ApiResult) => answer(result.body, result.status);

    const guarded = serverGuard(process.env.NEXT_PUBLIC_DEMO === "1");
    if (guarded) return respond(guarded);

    if (method !== "GET") {
      const problem = sameOriginProblem(request.headers, {
        body: declaresBody(request.headers),
        hasSessionCookie: readSessionCookie(request.headers.get("cookie")) !== null,
      });
      if (problem) return refuse(problem.status, problem.error);
    }

    try {
      await connectDB();
      const now = new Date();
      const session = await readSession(request, now);
      // Answered before the body is read
      if (!session) return refuse(401, "Sign in required");
      const store = scopedStore(mongoStore, session.user.id);
      const body = method === "GET" || method === "DELETE" ? undefined : await readBody(request);
      const params = (await ctx?.params) ?? {};
      const query = new URL(request.url).searchParams;
      return respond(await route.handler({ store, params, query, body, now }));
    } catch (error) {
      if (error instanceof ConflictError) return respond(fail(409, "Already exists"));
      console.error(error);
      return respond(fail(500, route.failure ?? "Request failed"));
    }
  };
}
