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
  emailAddressProblem,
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

test("a new address (invite) must be an email address, checked after trimming and lowercasing", () => {
  for (const bad of ["dan", "dan@", "@example.com", "dan@example", "dan @example.com", "dan@exa mple.com", "a@b.c", "admin@localhost"]) {
    assert.equal(inviteCreateSchema.safeParse({ email: bad, name: "Ann" }).success, false, `${JSON.stringify(bad)} passed`);
    assert.equal(emailAddressProblem(bad), "Enter a valid email address", `${JSON.stringify(bad)} has no problem`);
  }
  for (const good of ["dan@example.com", "  Dan.Muck+x@Example.CO.uk  "]) {
    assert.equal(inviteCreateSchema.safeParse({ email: good, name: "Ann" }).success, true, `${JSON.stringify(good)} failed`);
    assert.equal(emailAddressProblem(good), null, `${JSON.stringify(good)} has a problem`);
  }
  assert.equal(emailAddressProblem(""), "Enter a valid email address");
  assert.equal(emailAddressProblem(`${long(243)}@example.com`), "Enter a valid email address");
  const refused = inviteCreateSchema.safeParse({ email: "not an email", name: "Ann" });
  assert.equal(refused.success, false);
  if (!refused.success) assert.equal(refused.error.issues[0]?.message, "Enter a valid email address");
});

test("sign-in and recover only look an address up: any stored form passes, even one invite would refuse", () => {
  for (const email of ["admin@localhost", "dan", " Admin@LOCALHOST "]) {
    assert.equal(signInSchema.safeParse({ email, password: "x" }).success, true, `sign-in refused ${JSON.stringify(email)}`);
    assert.equal(recoverSchema.safeParse({ email, code: "c", password: "x" }).success, true, `recover refused ${JSON.stringify(email)}`);
  }
  assert.equal(signInSchema.parse({ email: " Admin@LOCALHOST ", password: "x" }).email, "admin@localhost");
  for (const email of ["", "   ", `${long(243)}@example.com`]) {
    assert.equal(signInSchema.safeParse({ email, password: "x" }).success, false, `sign-in passed ${JSON.stringify(email)}`);
    assert.equal(recoverSchema.safeParse({ email, code: "c", password: "x" }).success, false, `recover passed ${JSON.stringify(email)}`);
  }
});
