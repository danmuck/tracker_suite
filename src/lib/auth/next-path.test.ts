import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNextPath, signInHref } from "./next-path";

test("keeps a local path, with query and hash", () => {
  assert.equal(safeNextPath("/finance"), "/finance");
  assert.equal(safeNextPath("/finance?x=1#y"), "/finance?x=1#y");
  assert.equal(safeNextPath("/"), "/");
});

test("falls back to /dashboard for anything else", () => {
  const bad = [
    "//evil.example",
    "/\\evil.example",
    "https://evil.example",
    "javascript:alert(1)",
    "evil.example",
    "",
    "finance",
    "/a\\b",
    "/a\nb",
    "/a\tb",
    "/a\u0000b",
    "/a\u007fb",
    "/a\rb",
    null,
    undefined,
  ];
  for (const value of bad) assert.equal(safeNextPath(value), "/dashboard", String(JSON.stringify(value)));
});

test("the Sign in link comes back to the page it was clicked on", () => {
  assert.equal(signInHref("/finance/accounts", "?tab=cards"), "/login?next=%2Ffinance%2Faccounts%3Ftab%3Dcards");
  assert.equal(signInHref("/dashboard", ""), "/login?next=%2Fdashboard");
  // Home and the sign-in page itself carry no next
  assert.equal(signInHref("/", "?x=1"), "/login");
  assert.equal(signInHref("/login", "?next=%2Ffinance"), "/login");
  // What the sign-in page reads back is accepted as is
  const next = new URL(signInHref("/projects/view", "?id=abc"), "http://x").searchParams.get("next");
  assert.equal(safeNextPath(next), "/projects/view?id=abc");
});
