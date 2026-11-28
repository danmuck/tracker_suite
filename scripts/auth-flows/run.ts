// Drives the real server over HTTP against a throwaway MongoDB database and checks each property
// of sign-in, sessions, invites, recovery, reset links, admin actions and per-owner data.
//
//   node scripts/auth-flows/reset-db.mjs
//   AUTH_TRUSTED_PROXY_HEADER=x-test-forwarded-for MONGODB_URI=mongodb://localhost:27017/tracker_authflows \
//     NEXT_DIST_DIR=.next-authflows npx next dev -p 3034        (in another shell; restart after each reset)
//   TZ=America/New_York node --experimental-strip-types --no-warnings --import ./scripts/register-ts.mjs \
//     scripts/auth-flows/run.ts check --base http://localhost:3034
//
// The runner talks only to http://localhost:3034 (or 127.0.0.1:3034) and connects to MongoDB only at
// the hard-coded tracker_authflows, which must be empty. It inserts its own admin directly. Every
// password is random and lives only in this process; no line printed holds a password, cookie,
// token or recovery code. One ok/FAIL line per check; exits non-zero on any FAIL.

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import AuthEvent from "@/models/auth/AuthEvent";
import AuthSession from "@/models/auth/AuthSession";
import AuthThrottle from "@/models/auth/AuthThrottle";
import AuthToken from "@/models/auth/AuthToken";
import AuthUser from "@/models/auth/AuthUser";
import { passwordProblem } from "@/lib/auth/password-rules";
import { hashPassword } from "@/lib/auth/server/password";
import { generateRecoveryCodes } from "@/lib/auth/server/recovery-codes";
import { allRoutes } from "@/lib/data/all-routes";
import { MODELS, mongoStore } from "@/lib/data/mongo-store";
import { scopedStore } from "@/lib/data/scoped-store";
import { COLLECTIONS, type CollectionName } from "@/lib/data/store";
import { seedOwner } from "@/lib/data/test-support/isolation";
import {
  CODE_MISMATCH,
  COOKIE_NAME,
  CREDENTIALS_REFUSED,
  Flows,
  INVALID_LINK,
  tokenOf,
  type Jar,
  type Reply,
} from "./http";

const URI = "mongodb://localhost:27017/tracker_authflows";
const NAME = "tracker_authflows";
const ALLOWED_BASES = ["http://localhost:3034", "http://127.0.0.1:3034"];

const DAY_MS = 24 * 60 * 60 * 1000;
const HARD_S = 60 * 24 * 60 * 60;
const IDLE_MS = 14 * DAY_MS;
const TOO_MANY = "Too many attempts. Try again later.";
const SIGN_IN_REQUIRED = "Sign in required";

const NAMES = Object.keys(COLLECTIONS) as CollectionName[];

// ---------------------------------------------------------------------------------------------
// Secrets: every password, token and code this run knows of. Never printed; scanned for at the end.

const secrets = new Map<string, string>();
function secret(value: string, label: string): string {
  secrets.set(value, label);
  return value;
}
function redact(message: string): string {
  let out = message;
  for (const value of [...secrets.keys(), ...flowsTokens()]) if (value.length >= 8) out = out.split(value).join("[redacted]");
  return out;
}
let flows: Flows;
function flowsTokens(): string[] {
  return flows ? [...flows.sessionTokens] : [];
}

function codesAsSecrets(codes: string[], label: string): string[] {
  codes.forEach((code, i) => {
    secret(code, `${label} code ${i}`);
    secret(code.replaceAll("-", ""), `${label} code ${i} (raw)`);
  });
  return codes;
}

// ---------------------------------------------------------------------------------------------
// People

type Person = { id: string; email: string; name: string; password: string; codes: string[] };

function newPassword(email: string, label: string): string {
  for (;;) {
    const candidate = randomBytes(24).toString("base64url");
    if (passwordProblem(candidate, { email }) === null) return secret(candidate, label);
  }
}

async function insertUser(email: string, name: string, role: "admin" | "member"): Promise<Person> {
  const password = newPassword(email, `${email} password`);
  const { codes, hashes } = generateRecoveryCodes();
  codesAsSecrets(codes, email);
  const user = await AuthUser.create({
    email,
    name,
    passwordHash: await hashPassword(password),
    role,
    passwordChangedAt: new Date(),
    recoveryCodes: hashes.map((hash) => ({ hash })),
  });
  return { id: String(user._id), email, name, password, codes };
}

let addressCounter = 0;
/** A fresh caller address, so one scenario's address throttle never touches another's. */
function newAddress(): string {
  addressCounter++;
  return `10.${1 + Math.floor(addressCounter / 250)}.${Math.floor(addressCounter / 250) % 250}.${(addressCounter % 250) + 1}`;
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

async function sessionOf(jar: Jar) {
  return AuthSession.findOne({ tokenHash: sha256(tokenOf(jar)) }).lean();
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function idOf(body: unknown): string {
  const b = body as { _id?: string; data?: { _id?: string } } | undefined;
  const id = b?._id ?? b?.data?._id;
  if (typeof id !== "string") throw new Error("a create answered without an _id");
  return id;
}

// ---------------------------------------------------------------------------------------------
// Checks

let failures = 0;
async function check(label: string, run: () => Promise<string | void>): Promise<void> {
  try {
    const note = await run();
    console.log(`ok   ${label}${note ? ` (${note})` : ""}`);
  } catch (error) {
    failures++;
    console.log(`FAIL ${label}: ${redact(error instanceof Error ? error.message : String(error))}`);
  }
}

function expectStatus(reply: Reply, status: number, what: string): void {
  if (reply.status !== status) {
    // A refusal's body is a fixed message; a success body is not printed (it may hold codes or tokens).
    const detail = reply.status >= 400 && reply.text.length < 300 ? ` ${redact(reply.text)}` : "";
    throw new Error(`${what}: expected ${status}, got ${reply.status}${detail}`);
  }
}

function expectError(reply: Reply, status: number, error: string, what: string): void {
  expectStatus(reply, status, what);
  assert.deepEqual(reply.body, { error }, `${what}: body is not { error: ${JSON.stringify(error)} }`);
}

function countStatuses(replies: Reply[]): string {
  const counts = new Map<number, number>();
  for (const r of replies) counts.set(r.status, (counts.get(r.status) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => a[0] - b[0]).map(([s, n]) => `${n}x${s}`).join(", ");
}

type Raw = { _id: string; ownerId?: string; [key: string]: unknown };

async function rawDocs(name: CollectionName, filter: Record<string, unknown>): Promise<Raw[]> {
  const docs = await MODELS[name].find(filter).sort({ _id: 1 }).lean();
  return JSON.parse(JSON.stringify(docs)) as Raw[];
}

async function snapshot(owner: string): Promise<Record<string, Raw[]>> {
  const out: Record<string, Raw[]> = {};
  for (const name of NAMES) out[name] = await rawDocs(name, { ownerId: owner });
  return out;
}

/** Every document of every collection in the database, as JSON text, with its collection name. */
async function everyDocument(): Promise<{ collection: string; text: string }[]> {
  const db = mongoose.connection.db!;
  const out: { collection: string; text: string }[] = [];
  for (const c of await db.listCollections().toArray()) {
    for (const doc of await db.collection(c.name).find({}).toArray()) out.push({ collection: c.name, text: JSON.stringify(doc) });
  }
  return out;
}

async function main(): Promise<void> {
  const [command, flag, base] = process.argv.slice(2);
  if (command !== "check" || flag !== "--base" || !base) throw new Error("usage: run.ts check --base http://localhost:3034");
  const normalized = base.replace(/\/+$/, "");
  if (!ALLOWED_BASES.includes(normalized)) throw new Error(`Refusing base ${JSON.stringify(base)}: only ${ALLOWED_BASES.join(" or ")}`);
  flows = new Flows(normalized);
  const f = flows;

  await mongoose.connect(URI, { serverSelectionTimeoutMS: 5000 });
  const actual = mongoose.connection.db?.databaseName;
  if (actual !== NAME) throw new Error(`Connected to ${JSON.stringify(actual)}: only ${NAME} may be used`);
  const occupied: string[] = [];
  for (const c of await mongoose.connection.db!.listCollections().toArray()) {
    if ((await mongoose.connection.db!.collection(c.name).countDocuments()) > 0) occupied.push(c.name);
  }
  if (occupied.length > 0) throw new Error(`${NAME} is not empty (${occupied.join(", ")}): run reset-db.mjs and restart the server`);
  for (const model of [AuthUser, AuthSession, AuthToken, AuthThrottle, AuthEvent]) await (model as mongoose.Model<unknown>).syncIndexes();
  for (const name of NAMES) await MODELS[name].syncIndexes();

  const up = await f.send("GET", "/api/auth/session");
  if (up.status !== 200) throw new Error(`the server at ${normalized} answered ${up.status} to GET /api/auth/session`);

  const admin = await insertUser("admin@authflows.test", "Flows admin", "admin");
  const adminJar: Jar = { cookie: null };
  const signIn = (person: { email: string; password: string }, addr: string, jar?: Jar, password = person.password) =>
    f.send("POST", "/api/auth/sign-in", { jar, addr, body: { email: person.email, password } });
  const recent = async (jar: Jar, person: Person, addr: string) =>
    expectStatus(await f.send("POST", "/api/auth/reauth", { jar, addr, body: { password: person.password } }), 200, "reauth");
  const moduleGet = (jar: Jar | null, cookie?: string) =>
    f.send("GET", "/api/link-groups", { jar: jar ?? undefined, cookie });

  // ---- 1
  await check("1. without a cookie every module route answers 401 and GET /api/auth/session answers { user: null }", async () => {
    const addr = newAddress();
    const id = "a".repeat(24);
    const bad: string[] = [];
    for (const route of allRoutes) {
      const path = route.path.replace(/:[A-Za-z]+/g, id);
      const hasBody = route.method !== "GET" && route.method !== "DELETE";
      const reply = await f.send(route.method, path, { addr, body: hasBody ? {} : undefined });
      if (reply.status !== 401 || reply.body?.error !== SIGN_IN_REQUIRED) bad.push(`${route.method} ${route.path} ${reply.status}`);
    }
    const authRoutes: [string, string, unknown][] = [
      ["GET", "/api/auth/sessions", undefined],
      ["DELETE", `/api/auth/sessions/${id}`, undefined],
      ["POST", "/api/auth/sign-out", undefined],
      ["POST", "/api/auth/reauth", { password: "not the password" }],
      ["POST", "/api/auth/password", { currentPassword: "not the password", password: "not the password either" }],
      ["POST", "/api/auth/recovery-codes", undefined],
      ["GET", "/api/auth/users", undefined],
      ["POST", `/api/auth/users/${id}/disable`, undefined],
      ["POST", `/api/auth/users/${id}/enable`, undefined],
      ["GET", "/api/auth/invites", undefined],
      ["POST", "/api/auth/invites", { email: "x@authflows.test", name: "X" }],
      ["DELETE", `/api/auth/invites/${id}`, undefined],
      ["POST", "/api/auth/resets", { userId: id }],
      ["GET", "/api/auth/events", undefined],
    ];
    for (const [method, path, body] of authRoutes) {
      const reply = await f.send(method, path, { addr, body });
      if (reply.status !== 401) bad.push(`${method} ${path} ${reply.status}`);
    }
    assert.equal(bad.length, 0, `not 401: ${bad.join("; ")}`);
    const session = await f.send("GET", "/api/auth/session", { addr });
    expectStatus(session, 200, "GET /api/auth/session");
    assert.deepEqual(session.body, { user: null }, "GET /api/auth/session without a cookie is not { user: null }");
    return `${allRoutes.length} module routes, ${authRoutes.length} auth routes`;
  });

  // ---- 15
  await check("15. without a cookie (or with a forged one) a module GET and POST are 401 and the POST body is never applied", async () => {
    const addr = newAddress();
    expectError(await f.send("GET", "/api/link-groups", { addr }), 401, SIGN_IN_REQUIRED, "GET without a cookie");
    expectError(await f.send("POST", "/api/link-groups", { addr, body: { name: "Signed out group" } }), 401, SIGN_IN_REQUIRED, "POST without a cookie");
    const forged = `${COOKIE_NAME}=${randomBytes(32).toString("base64url")}`;
    expectError(await f.send("POST", "/api/link-groups", { addr, cookie: forged, body: { name: "Forged group" } }), 401, SIGN_IN_REQUIRED, "POST with a forged cookie");
    expectError(await f.send("GET", "/api/link-groups", { addr, cookie: forged }), 401, SIGN_IN_REQUIRED, "GET with a forged cookie");
    const written = await MODELS.linkGroups.countDocuments({ name: { $in: ["Signed out group", "Forged group"] } });
    assert.equal(written, 0, `${written} link groups were written by signed-out POSTs`);
  });

  // ---- 2
  await check("2. sign-in sets ts_session with the exact attributes; only the token's hash is stored", async () => {
    const before = Date.now();
    const reply = await signIn(admin, newAddress(), adminJar);
    expectStatus(reply, 200, "admin sign-in");
    const lines = reply.setCookies.filter((c) => c.startsWith(`${COOKIE_NAME}=`));
    assert.equal(lines.length, 1, `${lines.length} ${COOKIE_NAME} Set-Cookie lines`);
    assert.equal(reply.setCookies.length, 1, `${reply.setCookies.length} Set-Cookie lines in all`);
    const [pair, ...attributes] = lines[0].split(";").map((p) => p.trim());
    const token = pair.slice(COOKIE_NAME.length + 1);
    assert.ok(/^[A-Za-z0-9_-]{43}$/.test(token), "the cookie value is not 43 base64url characters (32 bytes)");
    const attrs = new Map(attributes.map((a) => {
      const eq = a.indexOf("=");
      return eq === -1 ? [a.toLowerCase(), ""] : [a.slice(0, eq).toLowerCase(), a.slice(eq + 1)];
    }));
    assert.deepEqual([...attrs.keys()].sort(), ["expires", "httponly", "max-age", "path", "samesite"], `attributes are ${[...attrs.keys()].join(", ")}`);
    assert.equal(attrs.get("path"), "/", "Path is not /");
    assert.equal(attrs.get("samesite"), "Lax", "SameSite is not Lax");
    const maxAge = Number(attrs.get("max-age"));
    assert.ok(maxAge > HARD_S - 30 && maxAge <= HARD_S, `Max-Age ${maxAge} is not about 60 days`);
    const expires = Date.parse(attrs.get("expires") ?? "");
    assert.ok(Math.abs(expires - (before + HARD_S * 1000)) < 30_000, "Expires is not about 60 days out");
    assert.ok(!reply.text.includes(token), "the sign-in body contains the cookie value");
    assert.deepEqual(reply.body, { user: { id: admin.id, email: admin.email, name: admin.name, role: "admin" } }, "sign-in body is not the user");

    const stored = await AuthSession.findOne({ tokenHash: sha256(token) }).lean();
    assert.ok(stored, "no AuthSession has the SHA-256 hex of the token");
    assert.equal(stored.userId, admin.id, "the session belongs to someone else");
    const idle = stored.expiresAt.getTime() - before;
    assert.ok(Math.abs(idle - IDLE_MS) < 60_000, `stored expiresAt is ${Math.round(idle / DAY_MS)} days out, not 14`);
    const hits = (await everyDocument()).filter((d) => d.text.includes(token)).map((d) => d.collection);
    assert.equal(hits.length, 0, `the token is stored in clear in ${hits.join(", ")}`);
    const session = await f.send("GET", "/api/auth/session", { jar: adminJar });
    assert.equal(session.body?.user?.email, admin.email, "GET /api/auth/session with the cookie is not the admin");
    return `Max-Age ${maxAge}`;
  });

  // ---- 3
  await check("3. with a valid cookie, a POST from another Origin or with neither header is 403; the right Origin passes", async () => {
    const addr = newAddress();
    const evil = "https://evil.example";
    const reauthBody = { password: admin.password };
    expectStatus(await f.send("POST", "/api/auth/reauth", { jar: adminJar, addr, body: reauthBody, origin: evil }), 403, "auth route, evil Origin");
    expectStatus(await f.send("POST", "/api/auth/reauth", { jar: adminJar, addr, body: reauthBody, origin: null }), 403, "auth route, no Origin");
    expectStatus(await f.send("POST", "/api/auth/reauth", { jar: adminJar, addr, body: reauthBody }), 200, "auth route, own Origin");
    expectStatus(await f.send("POST", "/api/link-groups", { jar: adminJar, addr, body: { name: "Evil origin group" }, origin: evil }), 403, "module route, evil Origin");
    expectStatus(await f.send("POST", "/api/link-groups", { jar: adminJar, addr, body: { name: "No origin group" }, origin: null }), 403, "module route, no Origin");
    expectStatus(
      await f.send("POST", "/api/link-groups", { jar: adminJar, addr, body: { name: "Origin group" }, headers: { "sec-fetch-site": "cross-site" } }),
      403,
      "module route, own Origin but Sec-Fetch-Site cross-site",
    );
    expectStatus(await f.send("POST", "/api/link-groups", { jar: adminJar, addr, body: { name: "Origin group" } }), 201, "module route, own Origin");
    const refused = await MODELS.linkGroups.countDocuments({ name: { $in: ["Evil origin group", "No origin group"] } });
    assert.equal(refused, 0, "a refused POST was applied");
    await MODELS.linkGroups.deleteMany({ name: "Origin group" });
  });

  // ---- 4
  await check("4. unknown email and wrong password answer byte-identically; each takes at least half a successful sign-in", async () => {
    const person = await insertUser("timing@authflows.test", "Timing", "member");
    const warm = newAddress();
    expectStatus(await signIn(person, warm, { cookie: null }), 200, "warm-up sign-in");
    expectStatus(await signIn({ email: "warm-unknown@authflows.test", password: person.password }, warm), 401, "warm-up unknown");
    const runs = 7;
    const ok: number[] = [];
    const unknown: Reply[] = [];
    const wrong: Reply[] = [];
    for (let i = 0; i < runs; i++) {
      const addr = newAddress();
      // A success clears the email's count, so the one wrong attempt per run never nears the limit.
      wrong.push(await signIn(person, addr, undefined, newPassword(person.email, "wrong password")));
      unknown.push(await signIn({ email: `nobody-${i}@authflows.test`, password: newPassword("x", "wrong password") }, addr));
      const success = await signIn(person, addr, { cookie: null });
      expectStatus(success, 200, `timing sign-in ${i}`);
      ok.push(success.ms);
    }
    for (const r of [...unknown, ...wrong]) expectError(r, 401, CREDENTIALS_REFUSED, "a refused sign-in");
    const [u, w] = [unknown[0], wrong[0]];
    assert.equal(u.text, w.text, "bodies differ");
    assert.deepEqual(u.headerNames, w.headerNames, `header names differ: ${u.headerNames.join(",")} vs ${w.headerNames.join(",")}`);
    for (const r of [...unknown, ...wrong]) {
      assert.equal(r.text, u.text, "a refused body differs from the others");
      assert.deepEqual(r.headerNames, u.headerNames, "a refused answer's header names differ");
    }
    const [mOk, mUnknown, mWrong] = [median(ok), median(unknown.map((r) => r.ms)), median(wrong.map((r) => r.ms))];
    const note = `medians: success ${mOk.toFixed(0)} ms, unknown ${mUnknown.toFixed(0)} ms, wrong ${mWrong.toFixed(0)} ms`;
    assert.ok(mUnknown >= mOk / 2, `unknown email is too fast (${note})`);
    assert.ok(mWrong >= mOk / 2, `wrong password is too fast (${note})`);
    return note;
  });

  // ---- 5
  await check("5. six wrong passwords: 1-5 are 401, the sixth is 429 with Retry-After <= 60; the right password is 429 during the block; other emails are not", async () => {
    const person = await insertUser("throttle@authflows.test", "Throttle", "member");
    const other = await insertUser("other@authflows.test", "Other", "member");
    const addr = newAddress();
    for (let i = 1; i <= 5; i++) {
      expectError(await signIn(person, addr, undefined, newPassword(person.email, "wrong password")), 401, CREDENTIALS_REFUSED, `wrong password ${i}`);
    }
    const sixth = await signIn(person, addr, undefined, newPassword(person.email, "wrong password"));
    expectError(sixth, 429, TOO_MANY, "sixth wrong password");
    const retry = Number(sixth.headers["retry-after"]);
    assert.ok(Number.isInteger(retry) && retry >= 1 && retry <= 60, `Retry-After is ${String(sixth.headers["retry-after"])}`);
    expectError(await signIn(person, addr, { cookie: null }), 429, TOO_MANY, "right password during the block");
    expectStatus(await signIn(other, addr, { cookie: null }), 200, "another email from the same address");
    // Move time: the block ends (as if 60 s passed); the next attempt is allowed.
    await AuthThrottle.updateOne({ key: `email:${person.email}` }, { $set: { blockedUntil: new Date(Date.now() - 1000) } });
    expectStatus(await signIn(person, addr, { cookie: null }), 200, "right password after the block passed");
    return `Retry-After ${retry}`;
  });

  await check("5b. the address throttle keys on the right-most trusted entry and blocks after 20 failures from one address", async () => {
    const real = newAddress();
    const spoofed = "9.9.9.9";
    expectStatus(await signIn({ email: "addr-probe@authflows.test", password: "not a real password" }, `${spoofed}, ${real}`), 401, "spoofed left entry");
    assert.ok(await AuthThrottle.exists({ key: `addr:${real}` }), "no throttle record for the right-most entry");
    assert.ok(!(await AuthThrottle.exists({ key: `addr:${spoofed}` })), "a throttle record was keyed on the spoofed left entry");
    const addr = newAddress();
    for (let i = 0; i < 20; i++) {
      expectStatus(await signIn({ email: `addr-${i}@authflows.test`, password: "not a real password" }, addr), 401, `failure ${i + 1} from one address`);
    }
    expectError(await signIn({ email: "addr-21@authflows.test", password: "not a real password" }, addr), 429, TOO_MANY, "21st from one address");
    expectError(await signIn({ email: "addr-22@authflows.test", password: "not a real password" }, `${newAddress()}, ${addr}`), 429, TOO_MANY, "21st with a fresh spoofed left entry");
    expectStatus(await signIn({ email: "addr-23@authflows.test", password: "not a real password" }, newAddress()), 401, "another address");
  });

  // ---- 14
  await check("14. 20 simultaneous wrong passwords for one fresh email: exactly 5 are 401 and 15 are 429", async () => {
    const addr = newAddress();
    const replies = await Promise.all(
      Array.from({ length: 20 }, () => signIn({ email: "parallel@authflows.test", password: "not a real password" }, addr)),
    );
    const n401 = replies.filter((r) => r.status === 401).length;
    const n429 = replies.filter((r) => r.status === 429).length;
    assert.ok(n401 === 5 && n429 === 15, `answers: ${countStatuses(replies)}`);
    return countStatuses(replies);
  });

  await check("14b. 20 simultaneous wrong passwords from one fresh address, each for its own email: all 20 are 401 (none 5xx); the 21st is 429", async () => {
    const addr = newAddress();
    const replies = await Promise.all(
      Array.from({ length: 20 }, (_, i) => signIn({ email: `burst-${i}@authflows.test`, password: "not a real password" }, addr)),
    );
    assert.ok(replies.every((r) => r.status === 401), `answers: ${countStatuses(replies)}`);
    expectError(await signIn({ email: "burst-20@authflows.test", password: "not a real password" }, addr), 429, TOO_MANY, "the 21st");
    return countStatuses(replies);
  });

  // ---- 6
  const member: Person = { id: "", email: "member@authflows.test", name: "Flows member", password: "", codes: [] };
  const memberJar: Jar = { cookie: null };
  await check("6. invite, accept, signed in as a member; the invite reused is the invalid-link message; 20 parallel accepts make one person", async () => {
    const addr = newAddress();
    await recent(adminJar, admin, addr);
    const created = await f.send("POST", "/api/auth/invites", { jar: adminJar, addr, body: { email: member.email, name: member.name } });
    expectStatus(created, 201, "create invite");
    const token = secret(created.body.token as string, "invite token");
    member.password = newPassword(member.email, "member password");
    const accepted = await f.send("POST", "/api/auth/invite/accept", { jar: memberJar, addr: newAddress(), body: { token, password: member.password } });
    expectStatus(accepted, 201, "accept invite");
    member.id = accepted.body.user.id;
    member.codes = codesAsSecrets(accepted.body.codes as string[], "member");
    assert.equal(member.codes.length, 10, "accept did not answer 10 codes");
    assert.equal(accepted.body.user.role, "member", "the invited person is not a member");
    const session = await f.send("GET", "/api/auth/session", { jar: memberJar });
    assert.equal(session.body?.user?.email, member.email, "the accepted invite did not sign the member in");
    expectError(
      await f.send("POST", "/api/auth/invite/accept", { addr: newAddress(), body: { token, password: newPassword(member.email, "x") } }),
      400,
      INVALID_LINK,
      "the invite reused",
    );
    expectError(
      await f.send("POST", "/api/auth/invite/accept", { addr: newAddress(), body: { token: "not-a-token", password: newPassword(member.email, "x") } }),
      400,
      INVALID_LINK,
      "a malformed token",
    );

    const race = await f.send("POST", "/api/auth/invites", { jar: adminJar, addr, body: { email: "race@authflows.test", name: "Race" } });
    expectStatus(race, 201, "create second invite");
    const raceToken = secret(race.body.token as string, "race invite token");
    const racePassword = newPassword("race@authflows.test", "race password");
    const raceAddr = newAddress();
    const replies = await Promise.all(
      Array.from({ length: 20 }, () =>
        f.send("POST", "/api/auth/invite/accept", { jar: { cookie: null }, addr: raceAddr, body: { token: raceToken, password: racePassword } }),
      ),
    );
    const won = replies.filter((r) => r.status === 201);
    for (const r of won) codesAsSecrets(r.body.codes as string[], "race");
    const lost = replies.filter((r) => r.status === 400 && r.body?.error === INVALID_LINK);
    assert.ok(won.length === 1 && lost.length === 19, `answers: ${countStatuses(replies)}`);
    const people = await AuthUser.countDocuments({ email: "race@authflows.test" });
    assert.equal(people, 1, `${people} people for one invite`);
    return countStatuses(replies);
  });

  // ---- 16
  await check("16. signing in again from the same cookie jar ends the first session", async () => {
    const addr = newAddress();
    const jar: Jar = { cookie: null };
    expectStatus(await signIn(member, addr, jar), 200, "first sign-in");
    const first = jar.cookie!;
    expectStatus(await signIn(member, addr, jar), 200, "second sign-in with the first cookie");
    assert.ok(jar.cookie && jar.cookie !== first, "the second sign-in did not set a new cookie");
    expectError(await moduleGet(null, first), 401, SIGN_IN_REQUIRED, "the first cookie");
    expectStatus(await moduleGet(jar), 200, "the second cookie");
  });

  // ---- 7
  await check("7. admin and member each create records in every module over HTTP; neither reaches the other's, by any id in a path, query or body; no 5xx", async () => {
    assert.ok(member.id, "no member (check 6 failed)");
    const owners = [
      { person: admin, jar: adminJar, tag: "admin" },
      { person: member, jar: memberJar, tag: "member" },
    ];
    // Breadth: every collection gets records for each owner through the route handlers, straight into this database.
    for (const { person } of owners) await seedOwner(scopedStore(mongoStore, person.id));

    // Over HTTP: each owner creates in every module and the record is theirs.
    const created = new Map<string, Record<string, string>>();
    for (const { person, jar, tag } of owners) {
      const addr = newAddress();
      const post = async (path: string, body: unknown) => {
        const reply = await f.send("POST", path, { jar, addr, body });
        expectStatus(reply, 201, `${tag} POST ${path}`);
        return idOf(reply.body);
      };
      const ids: Record<string, string> = {};
      ids.linkGroup = await post("/api/link-groups", { name: `HTTP group ${tag}` });
      ids.link = await post("/api/links", { groupId: ids.linkGroup, name: "HTTP link", url: "https://example.com/" });
      ids.listing = await post("/api/future/listings", { name: `HTTP listing ${tag}`, city: "Flows City", rent: 150000 });
      ids.tour = await post("/api/future/tours", { listingId: ids.listing, date: "2026-12-01" });
      ids.account = await post("/api/accounts", { name: `HTTP checking ${tag}`, type: "bank", balance: 1000 });
      ids.transaction = await post("/api/transactions", {
        amount: 12.5, date: "2026-11-01", description: `HTTP coffee ${tag}`, accountId: ids.account, type: "debit", categoryTags: ["other"],
      });
      ids.savings = await post("/api/accounts", { name: `HTTP savings ${tag}`, type: "bank", balance: 10 });
      ids.loan = await post("/api/accounts", { name: `HTTP loan ${tag}`, type: "debt", balance: 100, isLoan: true });
      ids.transfer = await post("/api/transactions", {
        amount: 5, date: "2026-11-01", description: `HTTP rent ${tag}`, accountId: ids.account, toAccountId: ids.savings, type: "transfer",
        categoryTags: ["other"], isRecurring: true, recurrenceRule: { frequency: "monthly", startDate: "2026-11-01" },
      });
      ids.project = await post("/api/projects", { name: `HTTP project ${tag}` });
      ids.task = await post("/api/tasks", { projectId: ids.project, title: `HTTP task ${tag}` });
      ids.workout = await post("/api/figure/workouts", { name: `HTTP workout ${tag}` });
      ids.run = await post("/api/figure/runs", { date: "2026-11-01", distance: 3, durationSeconds: 1500 });
      const where: Record<string, CollectionName> = {
        linkGroup: "linkGroups", link: "links", listing: "listings", tour: "tours", account: "accounts", transaction: "transactions",
        savings: "accounts", loan: "accounts", transfer: "transactions",
        project: "projects", task: "tasks", workout: "workouts", run: "runLogs",
      };
      for (const [key, id] of Object.entries(ids)) {
        const doc = await MODELS[where[key]].findById(id).lean<{ ownerId?: string }>();
        assert.equal(doc?.ownerId, person.id, `${tag}'s ${key} is not stored as theirs`);
      }
      created.set(tag, ids);
    }

    const getPaths = allRoutes.filter((r) => r.method === "GET" && !r.path.includes(":")).map((r) => r.path);
    let calls = 0;
    let serverErrors = 0;
    for (const [mine, theirs] of [[owners[0], owners[1]], [owners[1], owners[0]]]) {
      const addr = newAddress();
      const send = async (method: string, path: string, body?: unknown) => {
        calls++;
        const reply = await f.send(method, path, { jar: mine.jar, addr, body });
        if (reply.status >= 500) serverErrors++;
        return reply;
      };
      const theirIds = created.get(theirs.tag)!;
      const before = await snapshot(theirs.person.id);
      const foreign = Object.values(before).flat();
      const foreignIds = foreign.map((d) => d._id);
      const leaks = (reply: Reply, what: string) => {
        const hit = foreignIds.find((id) => reply.text.includes(id));
        assert.ok(!hit, `${mine.tag} got ${theirs.tag}'s record ${hit} from ${what}`);
      };

      for (const path of getPaths) leaks(await send("GET", path), `GET ${path}`);

      // A foreign id in the query
      const byAccount = await send("GET", `/api/transactions?accountId=${theirIds.account}`);
      expectStatus(byAccount, 200, "transactions by a foreign accountId");
      leaks(byAccount, "GET /api/transactions?accountId=<foreign>");
      const listed = (byAccount.body?.data ?? byAccount.body?.transactions ?? byAccount.body) as unknown[];
      assert.ok(Array.isArray(listed) && listed.length === 0, `transactions by a foreign accountId are not empty`);
      leaks(await send("GET", `/api/projections?accountId=${theirIds.account}`), "GET /api/projections?accountId=<foreign>");
      const byProject = await send("GET", `/api/tasks?projectId=${theirIds.project}`);
      leaks(byProject, "GET /api/tasks?projectId=<foreign>");
      assert.ok(byProject.status >= 400 || (Array.isArray(byProject.body) && byProject.body.length === 0), "tasks by a foreign projectId are not empty");

      // A foreign id in a POST body
      const bodies: [string, unknown][] = [
        ["/api/transactions", { amount: 5, date: "2026-11-02", description: "foreign account", accountId: theirIds.account, type: "debit", categoryTags: ["other"] }],
        ["/api/tasks", { projectId: theirIds.project, title: "foreign project" }],
        ["/api/links", { groupId: theirIds.linkGroup, name: "foreign group", url: "https://example.com/x" }],
        ["/api/future/tours", { listingId: theirIds.listing, date: "2026-12-02" }],
      ];
      for (const [path, body] of bodies) {
        const reply = await send("POST", path, body);
        assert.ok(reply.status >= 400 && reply.status < 500, `${mine.tag} POST ${path} with a foreign id answered ${reply.status}`);
        leaks(reply, `POST ${path} with a foreign id`);
      }

      // A foreign id in the body of a write to one's own records (or a new one) that names another record
      const myIds = created.get(mine.tag)!;
      const rule = { frequency: "monthly", startDate: "2026-11-01" };
      const ownWrites: [string, string, unknown][] = [
        ["PUT", `/api/transactions/${myIds.transfer}`, {
          amount: 5, date: "2026-11-01", description: "foreign transfer end", accountId: myIds.account, toAccountId: theirIds.account,
          type: "transfer", categoryTags: ["other"], isRecurring: true, recurrenceRule: rule,
        }],
        ["POST", "/api/accounts", { name: "foreign linked loan", type: "debt", balance: 1, isLoan: true, linkedAccountId: theirIds.account }],
        ["PUT", `/api/accounts/${myIds.loan}`, { name: `HTTP loan ${mine.tag}`, type: "debt", balance: 100, isLoan: true, linkedAccountId: theirIds.account }],
      ];
      for (const [method, path, body] of ownWrites) {
        const reply = await send(method, path, body);
        assert.ok(reply.status >= 400 && reply.status < 500, `${mine.tag} ${method} ${path} with a foreign id answered ${reply.status}`);
        leaks(reply, `${method} ${path} with a foreign id`);
      }

      // Every route, naming the other's records (one per collection plus the HTTP-made ones)
      const targets = new Map<string, Raw>();
      for (const name of NAMES) if (before[name][0]) targets.set(before[name][0]._id, before[name][0]);
      for (const id of Object.values(theirIds)) {
        const doc = foreign.find((d) => d._id === id);
        if (doc) targets.set(id, doc);
      }
      for (const route of allRoutes) {
        if (!route.path.includes(":")) {
          leaks(await send(route.method, route.path, route.method === "GET" ? undefined : {}), `${route.method} ${route.path}`);
          continue;
        }
        for (const record of targets.values()) {
          const url = route.path.replace(/:[A-Za-z]+/g, record._id);
          leaks(await send(route.method, url, route.method === "GET" || route.method === "DELETE" ? undefined : {}), `${route.method} ${route.path}`);
          if (route.method === "GET" || route.method === "DELETE") continue;
          const valid: Record<string, unknown> = { ...record };
          for (const key of ["_id", "ownerId", "createdAt", "updatedAt", "__v"]) delete valid[key];
          leaks(await send(route.method, url, valid), `${route.method} ${route.path} with a valid body`);
        }
      }
      assert.deepEqual(await snapshot(theirs.person.id), before, `${theirs.tag}'s records changed while ${mine.tag} probed them`);
      const mineNow = JSON.stringify(await snapshot(mine.person.id));
      const linked = foreignIds.find((id) => mineNow.includes(id));
      assert.ok(!linked, `${mine.tag} now has a record that names ${theirs.tag}'s ${linked}`);
    }
    assert.equal(serverErrors, 0, `${serverErrors} of ${calls} probes answered 5xx`);
    return `${calls} calls, none 5xx`;
  });

  // ---- 8
  await check("8. recovery: wrong code 400; right code sets the new password, ends every session, and every old code fails; one code in 20 parallel requests works once", async () => {
    assert.ok(member.id, "no member (check 6 failed)");
    const addr = newAddress();
    const extra: Jar = { cookie: null };
    expectStatus(await signIn(member, addr, extra), 200, "member second session");
    const clearThrottle = () => AuthThrottle.deleteMany({ key: { $in: [`email:${member.email}`, `addr:${addr}`] } });
    const recover = (code: string, password: string, at = addr) =>
      f.send("POST", "/api/auth/recover", { addr: at, body: { email: member.email, code, password } });

    const stranger = codesAsSecrets(generateRecoveryCodes().codes, "not the member's")[0];
    expectError(await recover(stranger, newPassword(member.email, "unused")), 400, CODE_MISMATCH, "wrong code");
    const oldPassword = member.password;
    const oldCodes = member.codes;
    const next = newPassword(member.email, "member password after recovery");
    const ok = await recover(oldCodes[0], next);
    expectStatus(ok, 200, "right code");
    member.password = next;
    member.codes = codesAsSecrets(ok.body.codes as string[], "member after recovery");
    assert.ok(!ok.setCookies.some((c) => c.startsWith(`${COOKIE_NAME}=`)), "recovery signed the person in");

    expectError(await moduleGet(memberJar), 401, SIGN_IN_REQUIRED, "the session from the invite");
    expectError(await moduleGet(extra), 401, SIGN_IN_REQUIRED, "the second session");
    expectError(await signIn(member, addr, undefined, oldPassword), 401, CREDENTIALS_REFUSED, "the old password");
    expectStatus(await signIn(member, addr, memberJar), 200, "the new password");

    for (const [i, code] of oldCodes.entries()) {
      await clearThrottle();
      expectError(await recover(code, newPassword(member.email, "unused")), 400, CODE_MISMATCH, `old code ${i}`);
    }
    await clearThrottle();

    const parallelAddr = newAddress();
    const parallelPassword = newPassword(member.email, "member password after parallel recovery");
    const replies = await Promise.all(Array.from({ length: 20 }, () => recover(member.codes[0], parallelPassword, parallelAddr)));
    const won = replies.filter((r) => r.status === 200);
    for (const r of won) codesAsSecrets(r.body.codes as string[], "member after parallel recovery");
    const otherwise = replies.filter((r) => r.status !== 200 && !(r.status === 400 && r.body?.error === CODE_MISMATCH) && r.status !== 429);
    assert.ok(won.length === 1 && otherwise.length === 0, `answers: ${countStatuses(replies)}`);
    member.password = parallelPassword;
    member.codes = won[0].body.codes as string[];
    await AuthThrottle.deleteMany({ key: { $in: [`email:${member.email}`, `addr:${parallelAddr}`] } });
    expectStatus(await signIn(member, addr, memberJar), 200, "member signs in after the parallel recovery");
    return countStatuses(replies);
  });

  // ---- 9
  await check("9. a reset link works once; disabling the member ends their session, cancels their link and refuses their sign-in; no admin disables themselves", async () => {
    assert.ok(member.id, "no member (check 6 failed)");
    const addr = newAddress();
    await recent(adminJar, admin, addr);
    const reset = await f.send("POST", "/api/auth/resets", { jar: adminJar, addr, body: { userId: member.id } });
    expectStatus(reset, 201, "create reset link");
    const token = secret(reset.body.token as string, "reset token");
    const next = newPassword(member.email, "member password after reset");
    const used = await f.send("POST", "/api/auth/reset/use", { addr: newAddress(), body: { token, password: next } });
    expectStatus(used, 200, "use reset link");
    member.password = next;
    member.codes = codesAsSecrets(used.body.codes as string[], "member after reset");
    expectError(await moduleGet(memberJar), 401, SIGN_IN_REQUIRED, "the member's session after the reset");
    expectError(
      await f.send("POST", "/api/auth/reset/use", { addr: newAddress(), body: { token, password: newPassword(member.email, "unused") } }),
      400,
      INVALID_LINK,
      "the reset link used twice",
    );
    expectStatus(await signIn(member, addr, memberJar), 200, "member signs in with the reset password");

    const second = await f.send("POST", "/api/auth/resets", { jar: adminJar, addr, body: { userId: member.id } });
    expectStatus(second, 201, "create another reset link");
    const secondToken = secret(second.body.token as string, "second reset token");

    expectError(await f.send("POST", `/api/auth/users/${member.id.toUpperCase()}/disable`, { jar: adminJar, addr }), 404, "Not found", "disable by an uppercase id");
    expectStatus(await moduleGet(memberJar), 200, "the member's session after the uppercase disable");
    expectStatus(await f.send("POST", `/api/auth/users/${member.id}/disable`, { jar: adminJar, addr }), 200, "disable the member");
    expectError(await moduleGet(memberJar), 401, SIGN_IN_REQUIRED, "the member's next request");
    assert.equal(await AuthSession.countDocuments({ userId: member.id }), 0, "a session of the disabled member is still stored");
    expectError(
      await f.send("POST", "/api/auth/reset/use", { addr: newAddress(), body: { token: secondToken, password: newPassword(member.email, "unused") } }),
      400,
      INVALID_LINK,
      "the disabled member's reset link",
    );
    expectError(await signIn(member, newAddress(), { cookie: null }), 401, CREDENTIALS_REFUSED, "the disabled member's sign-in");
    expectError(
      await f.send("POST", `/api/auth/users/${admin.id}/disable`, { jar: adminJar, addr }),
      400,
      "You cannot disable your own account",
      "the admin disabling themselves",
    );
    expectStatus(await moduleGet(adminJar), 200, "the admin after trying to disable themselves");

    expectStatus(await f.send("POST", `/api/auth/users/${member.id}/enable`, { jar: adminJar, addr }), 200, "enable the member");
    expectStatus(await signIn(member, newAddress(), memberJar), 200, "the enabled member signs in");
  });

  // ---- 10
  await check("10. a recent-only route answers 403 code reauth when reauthAt is old; after POST reauth it passes", async () => {
    const addr = newAddress();
    const stored = await sessionOf(adminJar);
    assert.ok(stored, "no stored admin session");
    await AuthSession.collection.updateOne({ _id: stored._id }, { $set: { reauthAt: new Date(Date.now() - 11 * 60 * 1000) } });
    const refused = await f.send("POST", "/api/auth/recovery-codes", { jar: adminJar, addr });
    expectStatus(refused, 403, "recovery codes with an old reauthAt");
    assert.deepEqual(refused.body, { error: "Confirm your password to continue", code: "reauth" }, "the 403 is not the reauth refusal");
    expectError(
      await f.send("POST", "/api/auth/reauth", { jar: adminJar, addr, body: { password: newPassword(admin.email, "wrong password") } }),
      401,
      CREDENTIALS_REFUSED,
      "reauth with a wrong password",
    );
    expectStatus(await f.send("POST", "/api/auth/recovery-codes", { jar: adminJar, addr }), 403, "recovery codes after a failed reauth");
    await recent(adminJar, admin, addr);
    const passed = await f.send("POST", "/api/auth/recovery-codes", { jar: adminJar, addr });
    expectStatus(passed, 200, "recovery codes after reauth");
    admin.codes = codesAsSecrets(passed.body.codes as string[], "admin regenerated");
  });

  await check("10b. reauth failures count on the person's reauth key: they never lock sign-in, and a locked sign-in never stops reauth", async () => {
    const person = await insertUser("reauther@authflows.test", "Reauther", "member");
    const jar: Jar = { cookie: null };
    expectStatus(await signIn(person, newAddress(), jar), 200, "sign-in");
    const addr = newAddress();
    const reauthWith = (password: string) => f.send("POST", "/api/auth/reauth", { jar, addr, body: { password } });
    for (let i = 1; i <= 5; i++) {
      expectError(await reauthWith(newPassword(person.email, "wrong password")), 401, CREDENTIALS_REFUSED, `wrong reauth ${i}`);
    }
    expectError(await reauthWith(newPassword(person.email, "wrong password")), 429, TOO_MANY, "sixth wrong reauth");
    assert.ok(await AuthThrottle.exists({ key: `reauth:${person.id}` }), "no reauth:<userId> throttle record");
    assert.ok(!(await AuthThrottle.exists({ key: `email:${person.email}` })), "reauth failures were counted on the sign-in email key");
    expectStatus(await signIn(person, newAddress(), { cookie: null }), 200, "sign-in while reauth is blocked");

    // The other way round: the sign-in key locked, reauth still works
    await AuthThrottle.deleteOne({ key: `reauth:${person.id}` });
    const signInAddr = newAddress();
    for (let i = 1; i <= 5; i++) {
      expectError(await signIn(person, signInAddr, undefined, newPassword(person.email, "wrong password")), 401, CREDENTIALS_REFUSED, `wrong sign-in ${i}`);
    }
    expectError(await signIn(person, signInAddr, { cookie: null }), 429, TOO_MANY, "right password while sign-in is blocked");
    expectStatus(await reauthWith(person.password), 200, "reauth while sign-in is blocked");
    assert.ok(!(await AuthThrottle.exists({ key: `reauth:${person.id}` })), "a successful reauth left its key");
  });

  // ---- 11
  await check("11. a session idle for 15 days, and one created 61 days ago, both answer 401", async () => {
    const addr = newAddress();
    const idle: Jar = { cookie: null };
    const old: Jar = { cookie: null };
    expectStatus(await signIn(admin, addr, idle), 200, "sign-in for the idle session");
    expectStatus(await signIn(admin, addr, old), 200, "sign-in for the old session");
    expectStatus(await moduleGet(idle), 200, "the idle session before");
    expectStatus(await moduleGet(old), 200, "the old session before");
    const now = Date.now();
    await AuthSession.collection.updateOne({ _id: (await sessionOf(idle))!._id }, { $set: { lastUsedAt: new Date(now - 15 * DAY_MS) } });
    await AuthSession.collection.updateOne({ _id: (await sessionOf(old))!._id }, { $set: { createdAt: new Date(now - 61 * DAY_MS) } });
    expectError(await moduleGet(idle), 401, SIGN_IN_REQUIRED, "the idle session");
    expectError(await moduleGet(old), 401, SIGN_IN_REQUIRED, "the 61-day-old session");
    assert.deepEqual((await f.send("GET", "/api/auth/session", { jar: idle })).body, { user: null }, "the idle session is still signed in");
    assert.deepEqual((await f.send("GET", "/api/auth/session", { jar: old })).body, { user: null }, "the old session is still signed in");
    expectStatus(await moduleGet(adminJar), 200, "the admin's current session");
  });

  await check("11b. a session created before the person's passwordChangedAt answers 401; one created at that moment still works, codes included", async () => {
    const person = await insertUser("stale@authflows.test", "Stale", "member");
    const jar: Jar = { cookie: null };
    expectStatus(await signIn(person, newAddress(), jar), 200, "sign-in");
    expectStatus(await moduleGet(jar), 200, "the session before");
    const userFilter = { _id: new mongoose.Types.ObjectId(person.id) };
    await AuthUser.collection.updateOne(userFilter, { $set: { passwordChangedAt: new Date(Date.now() + 60 * 60 * 1000) } });
    expectError(await moduleGet(jar), 401, SIGN_IN_REQUIRED, "the session once the password changed after it began");
    assert.deepEqual((await f.send("GET", "/api/auth/session", { jar })).body, { user: null }, "GET /api/auth/session still names the person");
    await AuthUser.collection.updateOne(userFilter, { $set: { passwordChangedAt: new Date(Date.now() - 60 * 60 * 1000) } });
    expectStatus(await moduleGet(jar), 200, "the session once passwordChangedAt is before it again");
    // At the session's own millisecond both the session and a codes write stay good (the write is
    // conditional on the password not having changed since the session began).
    const began = (await sessionOf(jar))!.createdAt;
    await AuthUser.collection.updateOne(userFilter, { $set: { passwordChangedAt: began } });
    expectStatus(await moduleGet(jar), 200, "the session when passwordChangedAt is its createdAt");
    const codes = await f.send("POST", "/api/auth/recovery-codes", { jar, addr: newAddress() });
    expectStatus(codes, 200, "new recovery codes when passwordChangedAt is the session's createdAt");
    codesAsSecrets(codes.body.codes as string[], "stale person regenerated");
  });

  // ---- 12
  await check("12. edgectl routes: 401 signed out, 403 for the member, reachable for the admin", async () => {
    const addr = newAddress();
    expectStatus(await f.send("GET", "/api/edgectl/status", { addr }), 401, "GET status signed out");
    expectStatus(await f.send("POST", "/api/edgectl/reconcile", { addr }), 401, "POST reconcile signed out");
    expectStatus(await f.send("GET", "/api/edgectl/ghosts", { addr }), 401, "GET ghosts signed out");
    expectError(await f.send("GET", "/api/edgectl/status", { jar: memberJar, addr }), 403, "Admins only", "GET status as the member");
    expectError(await f.send("POST", "/api/edgectl/reconcile", { jar: memberJar, addr }), 403, "Admins only", "POST reconcile as the member");
    expectError(await f.send("GET", "/api/edgectl/ghosts", { jar: memberJar, addr }), 403, "Admins only", "GET ghosts as the member");
    const status = await f.send("GET", "/api/edgectl/status", { jar: adminJar, addr });
    expectStatus(status, 200, "GET status as the admin");
    return `admin sees state ${String(status.body?.state)}`;
  });

  // ---- 17
  await check("17. password change: other sessions 401, this one keeps working with its new cookie, the old cookie is dead; new codes, the old ones and an open reset link fail", async () => {
    const person = await insertUser("changer@authflows.test", "Changer", "member");
    const addr = newAddress();
    const here: Jar = { cookie: null };
    const elsewhere: Jar = { cookie: null };
    expectStatus(await signIn(person, addr, here), 200, "sign-in here");
    expectStatus(await signIn(person, addr, elsewhere), 200, "sign-in elsewhere");
    await recent(adminJar, admin, addr);
    const reset = await f.send("POST", "/api/auth/resets", { jar: adminJar, addr, body: { userId: person.id } });
    expectStatus(reset, 201, "an admin creates a reset link before the change");
    const resetToken = secret(reset.body.token as string, "changer reset token");
    const next = newPassword(person.email, "changed password");
    expectError(
      await f.send("POST", "/api/auth/password", { jar: here, addr, body: { currentPassword: newPassword(person.email, "wrong"), password: next } }),
      400,
      "Current password is incorrect",
      "change with a wrong current password",
    );
    const oldCookie = here.cookie!;
    const oldCodes = person.codes;
    const changed = await f.send("POST", "/api/auth/password", { jar: here, addr, body: { currentPassword: person.password, password: next } });
    expectStatus(changed, 200, "change password");
    const newCodes = codesAsSecrets((changed.body?.codes ?? []) as string[], "changer after change");
    assert.equal(newCodes.length, 10, "the change did not answer 10 new codes");
    assert.deepEqual(Object.keys(changed.body).sort(), ["codes"], "the change answered more than { codes }");
    assert.ok(here.cookie && here.cookie !== oldCookie, "the change did not set a new cookie");
    expectError(await moduleGet(elsewhere), 401, SIGN_IN_REQUIRED, "the other session");
    expectError(await moduleGet(null, oldCookie), 401, SIGN_IN_REQUIRED, "the old cookie");
    expectStatus(await moduleGet(here), 200, "this session with its new cookie");
    expectError(await signIn(person, addr), 401, CREDENTIALS_REFUSED, "the old password");
    const oldPassword = person.password;
    person.password = next;
    person.codes = newCodes;
    expectStatus(await signIn(person, addr, { cookie: null }), 200, "the new password");
    assert.ok(oldPassword !== next);

    expectError(
      await f.send("POST", "/api/auth/reset/use", { addr: newAddress(), body: { token: resetToken, password: newPassword(person.email, "unused") } }),
      400,
      INVALID_LINK,
      "the reset link made before the change",
    );
    const recoverAddr = newAddress();
    const clearThrottle = () => AuthThrottle.deleteMany({ key: { $in: [`email:${person.email}`, `addr:${recoverAddr}`] } });
    const recover = (code: string, password: string) =>
      f.send("POST", "/api/auth/recover", { addr: recoverAddr, body: { email: person.email, code, password } });
    for (const [i, code] of oldCodes.entries()) {
      await clearThrottle();
      expectError(await recover(code, newPassword(person.email, "unused")), 400, CODE_MISMATCH, `old code ${i} after the change`);
    }
    await clearThrottle();
    const recovered = newPassword(person.email, "changer password after recovery");
    const ok = await recover(newCodes[0], recovered);
    expectStatus(ok, 200, "a new code after the change");
    person.password = recovered;
    person.codes = codesAsSecrets(ok.body.codes as string[], "changer after recovery");
    expectStatus(await signIn(person, recoverAddr, { cookie: null }), 200, "the password set with a new code");
  });

  // ---- 18
  await check("18. two admins disabling each other at the same moment leave at least one enabled", async () => {
    const two = await insertUser("admin2@authflows.test", "Admin two", "admin");
    const three = await insertUser("admin3@authflows.test", "Admin three", "admin");
    const outcomes: string[] = [];
    for (let round = 0; round < 5; round++) {
      const addr = newAddress();
      // Only these two are enabled admins for the round: the runner's admin is disabled directly (no event).
      await AuthUser.collection.updateOne({ _id: new mongoose.Types.ObjectId(admin.id) }, { $set: { disabledAt: new Date() } });
      await AuthUser.collection.updateMany({ email: { $in: [two.email, three.email] } }, { $unset: { disabledAt: "" } });
      const [j2, j3]: Jar[] = [{ cookie: null }, { cookie: null }];
      expectStatus(await signIn(two, addr, j2), 200, "admin two signs in");
      expectStatus(await signIn(three, addr, j3), 200, "admin three signs in");
      const [a, b] = await Promise.all([
        f.send("POST", `/api/auth/users/${three.id}/disable`, { jar: j2, addr }),
        f.send("POST", `/api/auth/users/${two.id}/disable`, { jar: j3, addr }),
      ]);
      const enabled = await AuthUser.countDocuments({ role: "admin", disabledAt: { $exists: false } });
      outcomes.push(`${a.status}/${b.status}`);
      assert.ok(enabled >= 1, `round ${round}: no enabled admin left (${a.status}/${b.status})`);
      for (const [reply, target] of [[a, three], [b, two]] as const) {
        const stored = await AuthUser.findById(target.id).lean();
        if (reply.status === 200) assert.ok(stored?.disabledAt, `round ${round}: a 200 left ${target.email} enabled`);
        else if (reply.status === 400) {
          assert.deepEqual(reply.body, { error: "At least one admin must stay enabled" }, `round ${round}: unexpected 400`);
          assert.ok(!stored?.disabledAt, `round ${round}: a 400 left ${target.email} disabled`);
        } else assert.equal(reply.status, 401, `round ${round}: answered ${reply.status}`);
      }
    }
    await AuthUser.collection.updateOne({ _id: new mongoose.Types.ObjectId(admin.id) }, { $unset: { disabledAt: "" } });
    expectStatus(await moduleGet(adminJar), 200, "the runner's admin after the rounds");

    // One admin disables another while a third (the runner's) stays enabled: 200, and the target's sessions end.
    const addr = newAddress();
    await AuthUser.collection.updateMany({ email: { $in: [two.email, three.email] } }, { $unset: { disabledAt: "" } });
    const [j2, j3]: Jar[] = [{ cookie: null }, { cookie: null }];
    expectStatus(await signIn(two, addr, j2), 200, "admin two signs in for the sequential round");
    expectStatus(await signIn(three, addr, j3), 200, "admin three signs in for the sequential round");
    expectStatus(await f.send("POST", `/api/auth/users/${three.id}/disable`, { jar: j2, addr }), 200, "admin two disables admin three");
    expectError(await moduleGet(j3), 401, SIGN_IN_REQUIRED, "admin three's session after the disable");
    assert.equal(await AuthSession.countDocuments({ userId: three.id }), 0, "a session of the disabled admin is still stored");
    expectStatus(await f.send("POST", `/api/auth/users/${three.id}/enable`, { jar: j2, addr }), 200, "admin two enables admin three again");
    expectStatus(await signIn(three, addr, j3), 200, "admin three signs in again");
    return `rounds: ${outcomes.join(", ")}; sequential 200`;
  });

  // ---- 13
  await check("13. AuthEvent holds one entry per action, and no stored document holds a password, token or code in clear", async () => {
    const stored = await AuthEvent.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$kind", n: { $sum: 1 } } }]);
    const actualKinds = new Map(stored.map((s) => [s._id, s.n]));
    const kinds = new Set([...actualKinds.keys(), ...f.expectedEvents.keys()]);
    const differ = [...kinds].filter((k) => (actualKinds.get(k) ?? 0) !== (f.expectedEvents.get(k) ?? 0));
    assert.equal(
      differ.length,
      0,
      `event counts differ: ${differ.map((k) => `${k} stored ${actualKinds.get(k) ?? 0}, expected ${f.expectedEvents.get(k) ?? 0}`).join("; ")}`,
    );
    const all = new Map(secrets);
    for (const token of f.sessionTokens) all.set(token, "a session token");
    const hits: string[] = [];
    for (const doc of await everyDocument()) {
      for (const [value, label] of all) if (doc.text.includes(value)) hits.push(`${label} in ${doc.collection}`);
    }
    assert.equal(hits.length, 0, `stored in clear: ${[...new Set(hits)].join("; ")}`);
    const total = [...actualKinds.values()].reduce((a, b) => a + b, 0);
    return `${total} events over ${actualKinds.size} kinds; ${all.size} secrets scanned`;
  });

  await check("every /api answer outside /api/edgectl (auth and module routes) is Cache-Control: no-store, and no answer body holds a session token", async () => {
    const cached = f.log.filter((l) => l.path.startsWith("/api/") && !l.path.startsWith("/api/edgectl") && !(l.cacheControl ?? "").includes("no-store"));
    assert.equal(cached.length, 0, `without no-store: ${[...new Set(cached.map((l) => `${l.method} ${l.path.split("?")[0]} ${l.status}`))].join("; ")}`);
    const leaked = f.log.filter((l) => [...f.sessionTokens].some((t) => l.text.includes(t)));
    assert.equal(leaked.length, 0, `a session token is in the body of ${[...new Set(leaked.map((l) => `${l.method} ${l.path}`))].join("; ")}`);
    return `${f.log.length} answers, ${f.sessionTokens.size} session tokens`;
  });
}

try {
  await main();
} catch (error) {
  failures++;
  console.log(`FAIL setup: ${redact(error instanceof Error ? error.message : String(error))}`);
} finally {
  await mongoose.disconnect();
}
console.log(failures === 0 ? "all checks ok" : `${failures} check(s) FAILED`);
process.exit(failures === 0 ? 0 : 1);
