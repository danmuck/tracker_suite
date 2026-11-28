// Reads a password from the terminal with echo off, for the auth scripts. Only call it when stdin
// is a TTY. The key handling is the pure feedHidden (src/lib/auth/server/hidden-input.ts).
import { feedHidden, startHidden } from "@/lib/auth/server/hidden-input";

// What followed a newline in the chunk that ended the previous line (a paste), for the next prompt.
let pending = "";

/** Reads one line from the terminal with echo off. Only called when stdin is a TTY. Keys: feedHidden. */
export function readHidden(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let reader = startHidden();
    let finished = false;
    const finish = (fn: () => void) => {
      finished = true;
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener("data", onData);
      process.stdout.write("\n");
      fn();
    };
    const onData = (chunk: string) => {
      if (finished) return;
      const result = feedHidden(reader, chunk);
      if (result.status === "reading") reader = result.reader;
      else if (result.status === "done") {
        pending = result.rest;
        finish(() => resolve(result.value));
      } else finish(() => reject(new Error("Cancelled")));
    };
    stdin.on("data", onData);
    if (pending) {
      const leftover = pending;
      pending = "";
      onData(leftover);
    }
  });
}
