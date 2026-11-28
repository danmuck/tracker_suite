import { test } from "node:test";
import assert from "node:assert/strict";
import { hashGate } from "./hash-gate";

test("never more than 2 run at once and they start in order", async () => {
  let running = 0;
  let peak = 0;
  const started: number[] = [];
  const releases: Array<() => void> = [];
  const jobs = Array.from({ length: 5 }, (_, i) =>
    hashGate(async () => {
      started.push(i);
      running++;
      peak = Math.max(peak, running);
      await new Promise<void>((resolve) => releases.push(resolve));
      running--;
      return i;
    }),
  );
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(started, [0, 1]);
  while (releases.length) {
    releases.shift()!();
    await new Promise((r) => setImmediate(r));
  }
  assert.deepEqual(await Promise.all(jobs), [0, 1, 2, 3, 4]);
  assert.deepEqual(started, [0, 1, 2, 3, 4]);
  assert.equal(peak, 2);
});

test("a rejection is passed on and frees its place", async () => {
  await assert.rejects(hashGate(async () => { throw new Error("boom"); }), /boom/);
  await assert.rejects(hashGate(async () => { throw new Error("boom"); }), /boom/);
  assert.equal(await hashGate(async () => "ok"), "ok");
});

test("a job that throws synchronously is a rejection too", async () => {
  await assert.rejects(hashGate((() => { throw new Error("sync"); }) as () => Promise<never>), /sync/);
  assert.equal(await hashGate(async () => 1), 1);
});
