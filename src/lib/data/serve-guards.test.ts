// Source-level guards for the switch to sessions and per-owner data: every module route reaches
// MongoDB only through serve(), which confines it to the signed-in person; edgectl answers admins
// only; auth routes run guard(). Reads files only; no database or server.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

const SRC = join(import.meta.dirname, "..", "..");
const API_DIR = join(SRC, "app", "api");
const THIS_FILE = join(import.meta.dirname, "serve-guards.test.ts");

function filesUnder(dir: string, keep: (name: string) => boolean): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(full, keep));
    else if (keep(entry.name)) out.push(full);
  }
  return out;
}

const isSource = (name: string) => /\.(ts|tsx|mjs|js)$/.test(name);
const isTest = (file: string) => /\.test\.(ts|tsx)$/.test(file) || file.split(sep).includes("test-support");
const rel = (file: string) => relative(SRC, file);

test("serve.ts is the only non-test file under src/ (besides mongo-store.ts) that names mongoStore", () => {
  const users = filesUnder(SRC, isSource)
    .filter((f) => !isTest(f) && !f.endsWith(join("data", "mongo-store.ts")))
    .filter((f) => /\bmongoStore\b/.test(readFileSync(f, "utf8")))
    .map(rel);
  assert.deepEqual(users, [join("lib", "data", "serve.ts")]);
});

test("serve.ts hands handlers mongoStore only through scopedStore(", () => {
  const source = readFileSync(join(SRC, "lib", "data", "serve.ts"), "utf8").replace(/^\s*\/\/.*$/gm, "");
  assert.match(source, /scopedStore\(mongoStore,/);
  const bare = source.split(/\bmongoStore\b/).length - 1;
  const imported = (source.match(/import \{[^}]*\bmongoStore\b[^}]*\} from/g) ?? []).length;
  const scoped = (source.match(/scopedStore\(mongoStore,/g) ?? []).length;
  assert.equal(bare, imported + scoped, "every other mention of mongoStore is the import");
});

// The opening of each exported handler, up to its body's first brace. Parameter lists here hold
// braces (`ctx: { params: Promise<{ id: string }> }`) but no parentheses.
const HANDLER = /export (?:async )?function (\w+)\(([^)]*)\)[^{]*\{/g;
const ADMIN_FIRST = /^\s*const (\w+) = await adminOnly\(request\);\s*if \(\1\) return \1;/;

test("every edgectl route handler calls adminOnly( before any other statement", () => {
  const files = filesUnder(join(API_DIR, "edgectl"), (n) => n === "route.ts");
  assert.ok(files.length >= 26, `found ${files.length} edgectl route files`);
  let handlers = 0;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const exports = source.split(/^export /m).length - 1;
    const found = [...source.matchAll(HANDLER)];
    assert.ok(found.length > 0, `${rel(file)}: no exported handler`);
    assert.equal(found.length, exports, `${rel(file)}: an export is not a handler function`);
    for (const match of found) {
      const [whole, name, params] = match;
      assert.match(params, /^request: Request\b/, `${rel(file)} ${name}: first parameter is request: Request`);
      const body = source.slice(match.index + whole.length);
      assert.match(body, ADMIN_FIRST, `${rel(file)} ${name}: first statement is the adminOnly check`);
      handlers++;
    }
  }
  assert.ok(handlers >= 28, `checked ${handlers} handlers`);
});

// Each exported handler of a route file with the source of its body (up to the next export).
function handlersOf(file: string): { name: string; params: string; body: string }[] {
  const source = readFileSync(file, "utf8");
  const found = [...source.matchAll(HANDLER)];
  return found.map((match, i) => {
    const start = match.index + match[0].length;
    const end = i + 1 < found.length ? found[i + 1].index : source.length;
    return { name: match[1], params: match[2], body: source.slice(start, end) };
  });
}

const AUTH_DIR = join(API_DIR, "auth");
const authPath = (file: string) => relative(AUTH_DIR, file).split(sep).slice(0, -1).join("/");

test("every auth route handler awaits guard(request, ...) before anything else it awaits", () => {
  const files = filesUnder(AUTH_DIR, (n) => n === "route.ts");
  assert.ok(files.length >= 18, `found ${files.length} auth route files`);
  let handlers = 0;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const found = handlersOf(file);
    assert.ok(found.length > 0, `${rel(file)}: no exported handler`);
    assert.equal(found.length, source.split(/^export /m).length - 1, `${rel(file)}: an export is not a handler function`);
    for (const { name, params, body } of found) {
      assert.match(params, /^request: Request\b/, `${rel(file)} ${name}: first parameter is request: Request`);
      const firstAwait = body.match(/await [^;]*/)?.[0] ?? "";
      assert.match(firstAwait, /^await guard\(request, \{/, `${rel(file)} ${name}: the first await is the guard`);
      handlers++;
    }
  }
  assert.ok(handlers >= 19, `checked ${handlers} handlers`);
});

// What each auth route asks guard() for. Dropping `admin` or `recent` from a route fails here.
const AUTH_NEEDS: Record<string, string[]> = {
  "GET events": ["admin"],
  "POST invite/accept": ["body"],
  "GET invites": ["admin"],
  "POST invites": ["admin", "recent", "body"],
  "DELETE invites/[id]": ["admin"],
  "POST password": ["session", "recent", "body"],
  "POST reauth": ["session", "body"],
  "POST recover": ["body"],
  "POST recovery-codes": ["session", "recent"],
  "POST reset/use": ["body"],
  "POST resets": ["admin", "recent", "body"],
  "GET session": [],
  "GET sessions": ["session"],
  "DELETE sessions/[id]": ["session"],
  "POST sign-in": ["body"],
  "POST sign-out": ["session"],
  "GET users": ["admin"],
  "POST users/[id]/disable": ["admin", "recent"],
  "POST users/[id]/enable": ["admin", "recent"],
};

test("each auth route asks guard() for exactly its listed needs", () => {
  const seen: Record<string, string[]> = {};
  for (const file of filesUnder(AUTH_DIR, (n) => n === "route.ts")) {
    for (const { name, body } of handlersOf(file)) {
      const literal = body.match(/await guard\(request, \{([^}]*)\}\)/);
      assert.ok(literal, `${rel(file)} ${name}: guard( is not called with an object literal`);
      const entries = literal[1].split(",").map((e) => e.trim()).filter(Boolean);
      for (const entry of entries) assert.match(entry, /^\w+: true$/, `${rel(file)} ${name}: need "${entry}" is not a plain true flag`);
      seen[`${name} ${authPath(file)}`] = entries.map((e) => e.split(":")[0]).sort();
    }
  }
  const expected = Object.fromEntries(Object.entries(AUTH_NEEDS).map(([k, v]) => [k, [...v].sort()]));
  assert.deepEqual(seen, expected);
});

test("every module route file outside auth/ and edgectl/ only exports serve( handlers", () => {
  const files = filesUnder(API_DIR, (n) => n === "route.ts").filter((f) => {
    const top = relative(API_DIR, f).split(sep)[0];
    return top !== "auth" && top !== "edgectl";
  });
  assert.ok(files.length >= 40, `found ${files.length} module route files`);
  const SERVE_IMPORT = 'import { serve } from "@/lib/data/serve";';
  const SERVE_EXPORT = /^export const (GET|POST|PUT|PATCH|DELETE) = serve\("(\1)", "[^"]+"\);$/;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.doesNotMatch(source, /from ["'](@\/models\/|mongoose)/, `${rel(file)} imports a model or mongoose`);
    const lines = source.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("//"));
    for (const line of lines) {
      if (line.startsWith("import ")) assert.equal(line, SERVE_IMPORT, `${rel(file)}: an import other than serve`);
      else assert.match(line, SERVE_EXPORT, `${rel(file)}: "${line}" is not a serve( export`);
    }
    assert.ok(lines.some((l) => SERVE_EXPORT.test(l)), `${rel(file)}: no serve( export`);
  }
});

test("serve.ts builds every answer through the one no-store helper", () => {
  const source = readFileSync(join(SRC, "lib", "data", "serve.ts"), "utf8");
  assert.equal((source.match(/NextResponse\.json\(/g) ?? []).length, 1, "NextResponse.json( appears once, in answer()");
  assert.match(source, /function answer\([^)]*\)[^{]*\{\s*const response = NextResponse\.json\([^;]*;\s*response\.headers\.set\("Cache-Control", "no-store"\);/);
});

test("no file under src/ sets strictQuery", () => {
  const setters = filesUnder(SRC, isSource)
    .filter((f) => f !== THIS_FILE && /strictQuery/.test(readFileSync(f, "utf8")))
    .map(rel);
  assert.deepEqual(setters, []);
});

test("src/lib/db.ts imports no model", () => {
  const source = readFileSync(join(SRC, "lib", "db.ts"), "utf8");
  assert.doesNotMatch(source, /from ["']@\/models\//);
  assert.doesNotMatch(source, /runSeeds/);
});
