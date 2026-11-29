// Creates the first admin account and prints its 10 recovery codes once. Needs a terminal: the
// password is read twice without echo, and there is no flag or variable that supplies it.
//
//   node --experimental-strip-types --no-warnings --import ./scripts/register-ts.mjs \
//     scripts/auth/create-admin.ts --db <name> --email <email> --name <name> [--uri <uri>]
//
// Stop the app first. Connects only to the database named by --db.

import mongoose from "mongoose";
import AuthUser from "@/models/auth/AuthUser";
import { confirmedPasswordProblem } from "@/lib/auth/password-rules";
import { emailAddressProblem } from "@/lib/auth/validators";
import { hashPassword } from "@/lib/auth/server/password";
import { generateRecoveryCodes } from "@/lib/auth/server/recovery-codes";
import { flagValue, parseTarget } from "@/lib/auth/server/script-target";
import { readHidden } from "./read-hidden";
import { connectTo } from "./target";

async function main() {
  const target = parseTarget(process.argv.slice(2));
  const email = flagValue(target.rest, "--email")?.trim().toLowerCase();
  const name = flagValue(target.rest, "--name")?.trim();
  if (!email || !name) throw new Error("--email and --name are required");
  // The same rule as an invite: a new account's address is always an email address
  const emailProblem = emailAddressProblem(email);
  if (emailProblem) throw new Error(`Refusing --email: ${emailProblem}`);
  if (!process.stdin.isTTY) throw new Error("Refusing: stdin is not a terminal, so the password cannot be read safely. Run this in a terminal.");

  await connectTo(target);
  try {
    // connectTo turns autoIndex off, so build the unique email index here, before anything is checked
    // or written: two admins with one email are then impossible, not just unlikely.
    await AuthUser.createIndexes();
    if (await AuthUser.exists({ email })) throw new Error(`Refusing: ${email} already exists`);

    const password = await readHidden("Password: ");
    const again = await readHidden("Password again: ");
    const problem = confirmedPasswordProblem(password, again, { email });
    if (problem) throw new Error(problem);

    const { codes, hashes } = generateRecoveryCodes();
    const user = await AuthUser.create({
      email,
      name,
      passwordHash: await hashPassword(password),
      role: "admin",
      passwordChangedAt: new Date(),
      recoveryCodes: hashes.map((hash) => ({ hash })),
    });
    console.log(`Created admin ${email} (id ${user.id}) in ${target.db}.`);
    console.log("Recovery codes (shown once; keep them somewhere safe):");
    for (const code of codes) console.log(`  ${code}`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
