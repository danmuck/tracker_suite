import { test } from "node:test";
import assert from "node:assert/strict";
import { safeNextPath } from "./next-path";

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
