// Password hashing is memory-hungry: at most two run at once, the rest wait in arrival order.
const MAX_RUNNING = 2;
let running = 0;
const waiting: Array<() => void> = [];

export async function hashGate<T>(run: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) {
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else {
    running++;
  }
  // a place is now held for this job (handed over by the job that finished, or taken above)
  try {
    return await run();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}
