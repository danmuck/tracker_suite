import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { fetcher, send, serverFetcher, serverSend, resetSignInRedirect } from "./request";
import { RequestError } from "@/lib/data/request-error";

type G = { window?: unknown; fetch?: unknown };
const g = globalThis as unknown as G;
let calls: string[];
let location: { pathname: string; search: string; href: string };
let saved: string | null;
let reply: () => Response;

function setup(source: "server" | "browser", pathname = "/finance/accounts", search = "?tab=a") {
  location = { pathname, search, href: "" };
  saved = source;
  g.window = { location, localStorage: { getItem: () => saved, setItem() {} } };
}

beforeEach(() => {
  calls = [];
  resetSignInRedirect();
  reply = () => new Response(JSON.stringify({ error: "Sign in required" }), { status: 401 });
  g.fetch = async (url: string) => {
    calls.push(url);
    return reply();
  };
  setup("server");
});
afterEach(() => {
  delete g.window;
  delete g.fetch;
});

test("a 401 redirects to sign-in with the current path, once, and still throws", async () => {
  await assert.rejects(fetcher("/api/accounts"), (e: RequestError) => e.status === 401 && e.message === "Sign in required");
  assert.equal(location.href, "/login?next=" + encodeURIComponent("/finance/accounts?tab=a"));
  location.href = "";
  await assert.rejects(send("/api/accounts", "POST", {}), RequestError);
  assert.equal(location.href, "");
  resetSignInRedirect();
  await assert.rejects(serverSend("/api/accounts", "DELETE"), RequestError);
  assert.notEqual(location.href, "");
});

test("auth routes and the sign-in page do not redirect", async () => {
  await assert.rejects(serverFetcher("/api/auth/session"), RequestError);
  await assert.rejects(serverSend("/api/auth/sign-in", "POST", {}), RequestError);
  assert.equal(location.href, "");
  setup("server", "/login", "");
  await assert.rejects(serverFetcher("/api/accounts"), RequestError);
  assert.equal(location.href, "");
});

test("browser data mode never calls fetch from fetcher or send; serverFetcher does", async () => {
  setup("browser");
  await fetcher("/api/links").catch(() => {});
  await send("/api/links", "POST", {}).catch(() => {});
  assert.deepEqual(calls, []);
  reply = () => new Response(JSON.stringify({ user: null }), { status: 200 });
  assert.deepEqual(await serverFetcher("/api/auth/session"), { user: null });
  assert.deepEqual(calls, ["/api/auth/session"]);
  reply = () => new Response("{}", { status: 401 });
  await assert.rejects(serverFetcher("/api/accounts"), RequestError);
  assert.equal(location.href, "");
});

test("a 403 reauth keeps its code and a 429 keeps Retry-After", async () => {
  reply = () => new Response(JSON.stringify({ error: "Confirm your password to continue", code: "reauth" }), { status: 403 });
  await assert.rejects(serverSend("/api/auth/invites", "POST", {}), (e: RequestError) => e.status === 403 && e.code === "reauth");
  reply = () => new Response("{}", { status: 429, headers: { "Retry-After": "120" } });
  await assert.rejects(serverSend("/api/auth/sign-in", "POST", {}), (e: RequestError) => e.status === 429 && e.retryAfterSeconds === 120);
});
