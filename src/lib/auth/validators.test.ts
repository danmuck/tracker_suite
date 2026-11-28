import { test } from "node:test";
import assert from "node:assert/strict";
import {
  inviteAcceptSchema,
  inviteCreateSchema,
  passwordChangeSchema,
  reauthSchema,
  recoverSchema,
  resetCreateSchema,
  resetUseSchema,
  signInSchema,
} from "./validators";

const long = (n: number) => "a".repeat(n);

test("sign-in trims and lowercases the email", () => {
  const out = signInSchema.parse({ email: "  Dan@Example.COM ", password: "x" });
  assert.deepEqual(out, { email: "dan@example.com", password: "x" });
});

test("email: 254 characters pass, 255 fail, empty fails, after trimming", () => {
  const email = (n: number) => `${long(n - 12)}@example.com`;
  assert.equal(signInSchema.safeParse({ email: email(254), password: "x" }).success, true);
  assert.equal(signInSchema.safeParse({ email: ` ${email(254)} `, password: "x" }).success, true);
  assert.equal(signInSchema.safeParse({ email: email(255), password: "x" }).success, false);
  assert.equal(signInSchema.safeParse({ email: "   ", password: "x" }).success, false);
});

test("password: 512 characters pass, 513 fail, empty fails, in every schema", () => {
  const cases: Array<[{ safeParse(v: unknown): { success: boolean } }, Record<string, string>, string]> = [
    [signInSchema, { email: "a@b.co" }, "password"],
    [inviteAcceptSchema, { token: "t" }, "password"],
    [recoverSchema, { email: "a@b.co", code: "c" }, "password"],
    [resetUseSchema, { token: "t" }, "password"],
    [reauthSchema, {}, "password"],
    [passwordChangeSchema, { currentPassword: "x" }, "password"],
    [passwordChangeSchema, { password: "x" }, "currentPassword"],
  ];
  for (const [schema, rest, field] of cases) {
    assert.equal(schema.safeParse({ ...rest, [field]: long(512) }).success, true);
    assert.equal(schema.safeParse({ ...rest, [field]: long(513) }).success, false);
    assert.equal(schema.safeParse({ ...rest, [field]: "" }).success, false);
  }
});

test("passwords are not trimmed", () => {
  const out = reauthSchema.parse({ password: "  spaced  " });
  assert.equal(out.password, "  spaced  ");
});

test("every schema requires all its fields and nothing is silently renamed", () => {
  assert.equal(signInSchema.safeParse({ email: "a@b.co" }).success, false);
  assert.equal(inviteCreateSchema.safeParse({ email: "a@b.co" }).success, false);
  assert.equal(inviteAcceptSchema.safeParse({ password: "x" }).success, false);
  assert.equal(recoverSchema.safeParse({ email: "a@b.co", password: "x" }).success, false);
  assert.equal(resetUseSchema.safeParse({ token: "t" }).success, false);
  assert.equal(passwordChangeSchema.safeParse({ password: "x" }).success, false);
});

test("invite create: email normalised, name trimmed and non-empty", () => {
  assert.deepEqual(inviteCreateSchema.parse({ email: " A@B.CO ", name: "  Ann  " }), { email: "a@b.co", name: "Ann" });
  assert.equal(inviteCreateSchema.safeParse({ email: "a@b.co", name: "   " }).success, false);
  assert.equal(inviteCreateSchema.safeParse({ email: "a@b.co", name: long(101) }).success, false);
});

test("recover: code is bounded", () => {
  assert.equal(recoverSchema.safeParse({ email: "a@b.co", code: long(65), password: "x" }).success, false);
  assert.equal(recoverSchema.safeParse({ email: "a@b.co", code: "", password: "x" }).success, false);
});

test("link tokens are bounded", () => {
  assert.equal(resetUseSchema.safeParse({ token: long(257), password: "x" }).success, false);
  assert.equal(inviteAcceptSchema.safeParse({ token: "", password: "x" }).success, false);
});

test("reset create: a person id is required and bounded", () => {
  assert.deepEqual(resetCreateSchema.parse({ userId: "a".repeat(24) }), { userId: "a".repeat(24) });
  assert.equal(resetCreateSchema.safeParse({}).success, false);
  assert.equal(resetCreateSchema.safeParse({ userId: "" }).success, false);
  assert.equal(resetCreateSchema.safeParse({ userId: long(65) }).success, false);
});

test("every email field must be an email address, checked after trimming and lowercasing", () => {
  const withEmail = (email: string) => [
    signInSchema.safeParse({ email, password: "x" }),
    inviteCreateSchema.safeParse({ email, name: "Ann" }),
    recoverSchema.safeParse({ email, code: "c", password: "x" }),
  ];
  for (const bad of ["dan", "dan@", "@example.com", "dan@example", "dan @example.com", "dan@exa mple.com", "a@b.c"]) {
    for (const r of withEmail(bad)) assert.equal(r.success, false, `${JSON.stringify(bad)} passed`);
  }
  for (const good of ["dan@example.com", "  Dan.Muck+x@Example.CO.uk  "]) {
    for (const r of withEmail(good)) assert.equal(r.success, true, `${JSON.stringify(good)} failed`);
  }
  const refused = signInSchema.safeParse({ email: "not an email", password: "x" });
  assert.equal(refused.success, false);
  if (!refused.success) assert.equal(refused.error.issues[0]?.message, "Enter a valid email address");
});
