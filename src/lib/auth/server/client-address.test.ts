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

const XFF = { AUTH_TRUSTED_PROXY_HEADER: "X-Forwarded-For" };
const xff = (value: string) => headers({ "x-forwarded-for": value });

test("unset or empty header name: null, and no header is read", () => {
  for (const env of [{}, { AUTH_TRUSTED_PROXY_HEADER: "" }]) {
    const reads: string[] = [];
    assert.equal(clientAddress(headers({ "x-forwarded-for": "1.2.3.4" }, reads), env), null);
    assert.deepEqual(reads, []);
  }
});

test("a single value", () => {
  assert.equal(clientAddress(xff("203.0.113.9"), XFF), "203.0.113.9");
});

test("by default the rightmost entry", () => {
  assert.equal(clientAddress(xff("1.1.1.1, 2.2.2.2"), XFF), "2.2.2.2");
});

test("a spoofed leftmost entry is never returned with one hop", () => {
  assert.equal(clientAddress(xff("6.6.6.6, 203.0.113.9"), XFF), "203.0.113.9");
  assert.equal(clientAddress(xff("6.6.6.6, 7.7.7.7, 203.0.113.9"), XFF), "203.0.113.9");
});

test("hops counts from the right", () => {
  const env = { ...XFF, AUTH_TRUSTED_PROXY_HOPS: "2" };
  assert.equal(clientAddress(xff("1.1.1.1, 2.2.2.2, 3.3.3.3"), env), "2.2.2.2");
});

test("more hops than entries: null", () => {
  assert.equal(clientAddress(xff("1.1.1.1, 2.2.2.2"), { ...XFF, AUTH_TRUSTED_PROXY_HOPS: "3" }), null);
});

test("a bad hops value is treated as 1", () => {
  for (const hops of ["", "0", "-1", "x", "1.5", "2x"]) {
    assert.equal(clientAddress(xff("1.1.1.1, 2.2.2.2"), { ...XFF, AUTH_TRUSTED_PROXY_HOPS: hops }), "2.2.2.2", hops);
  }
});

test("spaces around entries and empty entries are ignored", () => {
  assert.equal(clientAddress(xff("  1.1.1.1 ,  2.2.2.2  ,"), XFF), "2.2.2.2");
  assert.equal(clientAddress(xff(", 1.2.3.4"), XFF), "1.2.3.4");
});

test("missing, blank or non-IP values: null", () => {
  assert.equal(clientAddress(headers({}), XFF), null);
  assert.equal(clientAddress(xff("  "), XFF), null);
  assert.equal(clientAddress(xff("unknown"), XFF), null);
  assert.equal(clientAddress(xff("1.1.1.1, evil.example"), XFF), null);
  assert.equal(clientAddress(xff("203.0.113.9:4711"), XFF), null);
});

test("IPv6, bracketed or not, is lowercased", () => {
  assert.equal(clientAddress(xff("2001:DB8::1"), XFF), "2001:db8::1");
  assert.equal(clientAddress(xff("1.1.1.1, [2001:DB8::2]"), XFF), "2001:db8::2");
});
