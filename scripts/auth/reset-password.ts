// The last resort when nobody can sign in to an account and no admin can create a reset link for
// it: sets a new password, replaces the recovery codes (printed once), ends every session and
// unused reset link of that person, clears the sign-in throttle on their email, and records a
// password_reset_by_script event. Needs a terminal: the password is read twice without echo, and
// there is no flag or variable that supplies it.
//
//   node --experimental-strip-types --no-warnings --import ./scripts/register-ts.mjs \
//     scripts/auth/reset-password.ts --db <name> --email <email> [--uri <uri>]
//
// Connects only to the database named by --db.

import mongoose from "mongoose";
import AuthSession from "@/models/auth/AuthSession";
import AuthThrottle from "@/models/auth/AuthThrottle";
import AuthToken from "@/models/auth/AuthToken";
import AuthUser from "@/models/auth/AuthUser";
import { confirmedPasswordProblem } from "@/lib/auth/password-rules";
import { recordEvent } from "@/lib/auth/server/events";
import { hashPassword } from "@/lib/auth/server/password";
import { generateRecoveryCodes } from "@/lib/auth/server/recovery-codes";
import { flagValue, parseTarget } from "@/lib/auth/server/script-target";
import { readHidden } from "./read-hidden";
import { connectTo } from "./target";

async function main() {
  const target = parseTarget(process.argv.slice(2));
  const email = flagValue(target.rest, "--email")?.trim().toLowerCase();
  if (!email) throw new Error("--email is required");
  if (!process.stdin.isTTY) throw new Error("Refusing: stdin is not a terminal, so the password cannot be read safely. Run this in a terminal.");

  await connectTo(target);
  try {
    const user = await AuthUser.findOne({ email }).select("email role disabledAt").lean();
    if (!user) throw new Error(`Refusing: no account for ${email} in ${target.db}`);

    const password = await readHidden("New password: ");
    const again = await readHidden("New password again: ");
    const problem = confirmedPasswordProblem(password, again, { email });
    if (problem) throw new Error(problem);

    const { codes, hashes } = generateRecoveryCodes();
    const written = await AuthUser.updateOne(
      { _id: user._id },
      { $set: { passwordHash: await hashPassword(password), passwordChangedAt: new Date(), recoveryCodes: hashes.map((hash) => ({ hash })) } },
    );
    if (written.matchedCount !== 1) throw new Error(`The account ${email} disappeared before it could be changed`);

    // Stored references are String(_id), so every userId query uses that form.
    const userId = String(user._id);
    const sessions = await AuthSession.deleteMany({ userId });
    const links = await AuthToken.deleteMany({ kind: "reset", userId, usedAt: { $exists: false } });
    // A locked-out person was likely throttled: the new password works at once.
    await AuthThrottle.deleteOne({ key: `email:${email}` });
    await recordEvent("password_reset_by_script", null, { userId, email });

    console.log(`New password set for ${email} (${user.role}) in ${target.db}.`);
    console.log(`Ended ${sessions.deletedCount} session(s), cancelled ${links.deletedCount} unused reset link(s) and cleared the sign-in throttle.`);
    if (user.disabledAt) console.log("This account is disabled: it cannot sign in until an admin enables it.");
    console.log("Recovery codes (shown once; the old ones no longer work):");
    for (const code of codes) console.log(`  ${code}`);
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
