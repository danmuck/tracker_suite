// Password hashing is memory-hungry: at most two run at once, the rest wait in arrival order. At
// most MAX_WAITING wait; beyond that a job is refused at once, so a flood of requests cannot pile up
// unbounded work (the route answers 503 and gives the throttle attempt back).
const MAX_RUNNING = 2;
export const MAX_WAITING = 32;
let running = 0;
const waiting: Array<() => void> = [];

/** Thrown by hashGate when MAX_WAITING jobs are already waiting. */
export class HashBusyError extends Error {
  constructor() {
    super("Password hashing is busy");
    this.name = "HashBusyError";
  }
}

export async function hashGate<T>(run: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) throw new HashBusyError();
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
