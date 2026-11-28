import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clearSessionCookie,
  readSessionCookie,
  serializeSessionCookie,
  sessionCookieName,
} from "./cookie";

const PROD = { NODE_ENV: "production" };
const DEV = { NODE_ENV: "development" };
const TOKEN = "a".repeat(43);

test("cookie name is host-prefixed only in production", () => {
  assert.equal(sessionCookieName(PROD), "__Host-ts_session");
  assert.equal(sessionCookieName(DEV), "ts_session");
  assert.equal(sessionCookieName({}), "ts_session");
});

test("production cookie is HttpOnly, SameSite=Lax, Path=/, Secure with Max-Age and Expires", () => {
  const expiresAt = new Date(Date.now() + 3_600_000);
  const parts = serializeSessionCookie(TOKEN, expiresAt, PROD).split("; ");
  assert.equal(parts[0], `__Host-ts_session=${TOKEN}`);
  assert.deepEqual(
    parts.filter((p) => !p.startsWith("__Host") && !p.startsWith("Max-Age") && !p.startsWith("Expires")),
    ["Path=/", "HttpOnly", "SameSite=Lax", "Secure"],
  );
  const maxAge = Number(parts.find((p) => p.startsWith("Max-Age="))!.slice(8));
  assert.ok(maxAge >= 3599 && maxAge <= 3600, `Max-Age ${maxAge}`);
  assert.ok(parts.includes(`Expires=${expiresAt.toUTCString()}`));
});

test("development cookie has no Secure and no prefix", () => {
  const cookie = serializeSessionCookie(TOKEN, new Date(Date.now() + 60_000), DEV);
  assert.ok(cookie.startsWith(`ts_session=${TOKEN}; `));
  assert.ok(!cookie.includes("Secure"));
  assert.ok(cookie.includes("HttpOnly"));
  assert.ok(cookie.includes("SameSite=Lax"));
  assert.ok(cookie.includes("Path=/"));
});

test("an expiry in the past gives Max-Age=0", () => {
  const cookie = serializeSessionCookie(TOKEN, new Date(Date.now() - 5000), DEV);
  assert.ok(cookie.includes("Max-Age=0"));
});

test("clearing sets an empty value that expired in 1970", () => {
  assert.equal(
    clearSessionCookie(PROD),
    "__Host-ts_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Secure",
  );
  assert.equal(
    clearSessionCookie(DEV),
    "ts_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  );
});

test("readSessionCookie finds the session among other cookies", () => {
  assert.equal(readSessionCookie(`theme=dark; ts_session=${TOKEN}; other=1`, DEV), TOKEN);
  assert.equal(readSessionCookie(`ts_session=${TOKEN}`, DEV), TOKEN);
  assert.equal(readSessionCookie(`__Host-ts_session=${TOKEN}`, PROD), TOKEN);
});

test("readSessionCookie ignores a cookie of the wrong name, empty values and no header", () => {
  assert.equal(readSessionCookie(`ts_session=${TOKEN}`, PROD), null);
  assert.equal(readSessionCookie(`__Host-ts_session=${TOKEN}`, DEV), null);
  assert.equal(readSessionCookie(`xts_session=${TOKEN}`, DEV), null);
  assert.equal(readSessionCookie("ts_session=", DEV), null);
  assert.equal(readSessionCookie("", DEV), null);
  assert.equal(readSessionCookie(null, DEV), null);
});
