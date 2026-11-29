import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { files, findDirectAccess } from "@/lib/data/test-support/direct-access";

test("Auth client code reaches the server only through the request helper", () => {
  const root = join(process.cwd(), "src", "hooks", "auth");
  const all = files(root);
  assert.ok(all.length >= 2);
  const offenders = all.flatMap((f) => findDirectAccess(readFileSync(f, "utf8")).map((line) => `${f}:${line}`));
  assert.deepEqual(offenders, []);
  for (const hook of all) assert.match(readFileSync(hook, "utf8"), /from "@\/hooks\/request"/, hook);
});
