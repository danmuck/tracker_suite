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

test("every auth route calls guard(", () => {
  const files = filesUnder(join(API_DIR, "auth"), (n) => n === "route.ts");
  assert.ok(files.length > 0);
  for (const file of files) assert.match(readFileSync(file, "utf8"), /\bguard\(/, `${rel(file)} calls guard(`);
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
