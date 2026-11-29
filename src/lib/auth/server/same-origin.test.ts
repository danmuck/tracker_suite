import { test } from "node:test";
import assert from "node:assert/strict";
import { sameOriginProblem } from "./same-origin";

function headers(entries: Record<string, string>) {
  const map = new Map(Object.entries(entries).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name: string) => map.get(name.toLowerCase()) ?? null };
}

const GET = { body: false, hasSessionCookie: false };
const POST = { body: true, hasSessionCookie: true };
const JSON_TYPE = { "content-type": "application/json" };

test("same-origin fetch with a JSON body passes", () => {
  const h = headers({ host: "app.test", "sec-fetch-site": "same-origin", origin: "https://app.test", ...JSON_TYPE });
  assert.equal(sameOriginProblem(h, POST), null);
});

test("a charset suffix on the content type is fine", () => {
  const h = headers({ host: "app.test", origin: "https://app.test", "content-type": "Application/JSON; charset=utf-8" });
  assert.equal(sameOriginProblem(h, POST), null);
});

test("Sec-Fetch-Site other than same-origin is refused with 403", () => {
  for (const site of ["cross-site", "same-site", "none"]) {
    const h = headers({ host: "app.test", "sec-fetch-site": site, ...JSON_TYPE });
    assert.equal(sameOriginProblem(h, POST)?.status, 403, site);
  }
});

test("Origin of another site is refused with 403, even with a session cookie", () => {
  const h = headers({ host: "app.test", origin: "https://evil.example", ...JSON_TYPE });
  assert.equal(sameOriginProblem(h, POST)?.status, 403);
});

test("Origin that differs only by port, or is null or unparseable, is refused", () => {
  for (const origin of ["https://app.test:8443", "null", "not a url"]) {
    const h = headers({ host: "app.test", origin, ...JSON_TYPE });
    assert.equal(sameOriginProblem(h, POST)?.status, 403, origin);
  }
});

test("Origin with a port matches a Host with the same port", () => {
  const h = headers({ host: "localhost:3030", origin: "http://localhost:3030", ...JSON_TYPE });
  assert.equal(sameOriginProblem(h, POST), null);
});

test("Origin present but no Host is refused", () => {
  assert.equal(sameOriginProblem(headers({ origin: "https://app.test", ...JSON_TYPE }), POST)?.status, 403);
});

test("neither Origin nor Sec-Fetch-Site: refused with a session cookie, allowed without", () => {
  const h = headers({ host: "app.test", ...JSON_TYPE });
  assert.equal(sameOriginProblem(h, { body: true, hasSessionCookie: true })?.status, 403);
  assert.equal(sameOriginProblem(h, { body: true, hasSessionCookie: false }), null);
});

test("a body that is not JSON is refused with 415", () => {
  for (const type of ["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", ""]) {
    const h = headers({ host: "app.test", origin: "https://app.test", ...(type ? { "content-type": type } : {}) });
    assert.equal(sameOriginProblem(h, POST)?.status, 415, type);
  }
});

test("no body, no content type needed", () => {
  const h = headers({ host: "app.test", origin: "https://app.test" });
  assert.equal(sameOriginProblem(h, { body: false, hasSessionCookie: true }), null);
  assert.equal(sameOriginProblem(headers({ host: "app.test" }), GET), null);
});

test("origin problems come before content-type problems", () => {
  const h = headers({ host: "app.test", origin: "https://evil.example", "content-type": "text/plain" });
  assert.equal(sameOriginProblem(h, POST)?.status, 403);
});

test("Sec-Fetch-Site same-origin alone, with a session cookie, passes", () => {
  const h = headers({ host: "app.test", "sec-fetch-site": "same-origin", ...JSON_TYPE });
  assert.equal(sameOriginProblem(h, POST), null);
});

test("an Origin naming the scheme's default port matches a Host without one", () => {
  const h = headers({ host: "app.test", origin: "https://app.test:443", ...JSON_TYPE });
  assert.equal(sameOriginProblem(h, POST), null);
});
