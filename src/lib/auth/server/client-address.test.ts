import { test } from "node:test";
import assert from "node:assert/strict";
import { clientAddress } from "./client-address";

function headers(entries: Record<string, string>, reads: string[] = []) {
  const map = new Map(Object.entries(entries).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    get: (name: string) => {
      reads.push(name);
      return map.get(name.toLowerCase()) ?? null;
    },
  };
}

test("unset or empty setting: null, and no header is read", () => {
  for (const env of [{}, { AUTH_TRUSTED_PROXY_HEADER: "" }]) {
    const reads: string[] = [];
    assert.equal(clientAddress(headers({ "x-forwarded-for": "1.2.3.4" }, reads), env), null);
    assert.deepEqual(reads, []);
  }
});

test("returns the header's value", () => {
  const env = { AUTH_TRUSTED_PROXY_HEADER: "x-real-ip" };
  assert.equal(clientAddress(headers({ "x-real-ip": "203.0.113.9" }), env), "203.0.113.9");
});

test("takes the first entry of a list and trims spaces", () => {
  const env = { AUTH_TRUSTED_PROXY_HEADER: "X-Forwarded-For" };
  assert.equal(clientAddress(headers({ "x-forwarded-for": "  203.0.113.9 , 10.0.0.1, 10.0.0.2" }), env), "203.0.113.9");
});

test("the named header missing or blank: null", () => {
  const env = { AUTH_TRUSTED_PROXY_HEADER: "x-real-ip" };
  assert.equal(clientAddress(headers({}), env), null);
  assert.equal(clientAddress(headers({ "x-real-ip": "  " }), env), null);
  assert.equal(clientAddress(headers({ "x-real-ip": ", 1.2.3.4" }), env), null);
});
