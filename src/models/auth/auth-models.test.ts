// Inspects schemas only; no database connection is opened.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Model } from "mongoose";
import AuthSession from "./AuthSession";
import AuthToken from "./AuthToken";
import AuthThrottle from "./AuthThrottle";
import AuthEvent from "./AuthEvent";

const SIX_MONTHS = 15552000;

function check(model: Model<never>, expected: Record<string, { type: string; required?: boolean }>) {
  for (const [path, want] of Object.entries(expected)) {
    const p = model.schema.path(path);
    assert.ok(p, `${path} exists`);
    assert.equal(p.instance, want.type, `${path} type`);
    assert.equal(!!p.isRequired, !!want.required, `${path} required`);
  }
}

function indexOn(model: Model<never>, field: string) {
  return model.schema.indexes().find(([keys]) => Object.keys(keys).length === 1 && field in keys);
}

function isUnique(model: Model<never>, field: string) {
  return model.schema.path(field).options.unique === true;
}

function ttl(model: Model<never>, field: string) {
  return indexOn(model, field)?.[1]?.expireAfterSeconds;
}

test("AuthSession", () => {
  const m = AuthSession as unknown as Model<never>;
  check(m, {
    tokenHash: { type: "String", required: true },
    userId: { type: "String", required: true },
    lastUsedAt: { type: "Date", required: true },
    reauthAt: { type: "Date" },
    expiresAt: { type: "Date", required: true },
    userAgent: { type: "String" },
    address: { type: "String" },
    createdAt: { type: "Date" },
    updatedAt: { type: "Date" },
  });
  assert.ok(isUnique(m, "tokenHash"));
  assert.ok(indexOn(m, "userId"));
  assert.equal(ttl(m, "expiresAt"), 0);
  assert.equal(m.schema.path("userAgent").options.maxlength, 300);
});

test("AuthToken", () => {
  const m = AuthToken as unknown as Model<never>;
  check(m, {
    kind: { type: "String", required: true },
    tokenHash: { type: "String", required: true },
    email: { type: "String" },
    name: { type: "String" },
    userId: { type: "String" },
    createdBy: { type: "String", required: true },
    expiresAt: { type: "Date", required: true },
    usedAt: { type: "Date" },
    createdAt: { type: "Date" },
    updatedAt: { type: "Date" },
  });
  assert.deepEqual(m.schema.path("kind").options.enum, ["invite", "reset"]);
  assert.ok(isUnique(m, "tokenHash"));
  assert.equal(ttl(m, "expiresAt"), 0);
  assert.equal(m.schema.path("email").options.lowercase, true);
  assert.equal(m.schema.path("email").options.trim, true);
  assert.equal(m.schema.path("role"), undefined, "invites create members only");
});

test("AuthThrottle", () => {
  const m = AuthThrottle as unknown as Model<never>;
  check(m, {
    key: { type: "String", required: true },
    count: { type: "Number" },
    windowStart: { type: "Date", required: true },
    blockedUntil: { type: "Date" },
    expiresAt: { type: "Date", required: true },
  });
  assert.ok(isUnique(m, "key"));
  assert.equal(m.schema.path("count").options.default, 0);
  assert.equal(ttl(m, "expiresAt"), 0);
  assert.equal(m.schema.path("createdAt"), undefined);
});

test("AuthEvent", () => {
  const m = AuthEvent as unknown as Model<never>;
  check(m, {
    kind: { type: "String", required: true },
    userId: { type: "String" },
    email: { type: "String" },
    address: { type: "String" },
    userAgent: { type: "String" },
    at: { type: "Date", required: true },
  });
  assert.ok(indexOn(m, "userId"));
  assert.equal(ttl(m, "at"), SIX_MONTHS);
  assert.equal(m.schema.path("userAgent").options.maxlength, 300);
  assert.equal(m.schema.path("createdAt"), undefined, "no timestamps, only at");
});

test("no auth model has an owner, password, token or code path", () => {
  for (const m of [AuthSession, AuthToken, AuthThrottle, AuthEvent] as unknown as Model<never>[]) {
    for (const forbidden of ["ownerId", "password", "token", "code"]) {
      assert.equal(m.schema.path(forbidden), undefined, `${m.modelName} has no ${forbidden}`);
    }
  }
});
