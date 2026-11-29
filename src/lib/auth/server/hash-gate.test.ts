import { test } from "node:test";
import assert from "node:assert/strict";
import { HashBusyError, MAX_WAITING, hashGate } from "./hash-gate";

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

/** Holds `n` jobs in the gate; each records its index when it starts and waits to be released. */
function hold(n: number, started: number[], releases: Array<() => void>, offset = 0) {
  return Array.from({ length: n }, (_, i) =>
    hashGate(async () => {
      started.push(offset + i);
      await new Promise<void>((resolve) => releases.push(resolve));
      return offset + i;
    }),
  );
}

async function drain(releases: Array<() => void>) {
  while (releases.length) {
    releases.shift()!();
    await new Promise((r) => setImmediate(r));
  }
}

test("at most 32 wait: the next one is refused at once with HashBusyError and runs nothing", async () => {
  assert.equal(MAX_WAITING, 32);
  const started: number[] = [];
  const releases: Array<() => void> = [];
  const held = hold(2 + MAX_WAITING, started, releases);
  await new Promise((r) => setImmediate(r));
  let ran = false;
  const refused = hashGate(async () => {
    ran = true;
  });
  await assert.rejects(refused, (err: unknown) => err instanceof HashBusyError && err.name === "HashBusyError");
  assert.equal(ran, false);
  await drain(releases);
  assert.equal((await Promise.all(held)).length, 2 + MAX_WAITING);
  // once the queue is empty again a job runs
  assert.equal(await hashGate(async () => "after"), "after");
});

test("waiting jobs start in arrival order, also after a refusal", async () => {
  const started: number[] = [];
  const releases: Array<() => void> = [];
  const first = hold(2 + MAX_WAITING, started, releases);
  await new Promise((r) => setImmediate(r));
  await assert.rejects(hashGate(async () => -1), HashBusyError);
  releases.shift()!(); // one place frees: the first waiting job (index 2) starts
  await new Promise((r) => setImmediate(r));
  const late = hold(1, started, releases, 100); // fits again, and queues behind the rest
  await drain(releases);
  await Promise.all([...first, ...late]);
  assert.deepEqual(started, [...Array.from({ length: 2 + MAX_WAITING }, (_, i) => i), 100]);
});
