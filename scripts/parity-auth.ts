// Signs the HTTP parity runners in: every module route now needs a session.
//
// Makes sure a parity admin exists in tracker_parity (and only there: the URI is hard-coded and the
// connected database name is checked), with a fresh random password that lives only in this
// process's memory and is never printed. Then signs in over HTTP and returns the headers every
// later request sends. The server under test must be on tracker_parity too, or the sign-in fails.

import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import AuthUser from "@/models/auth/AuthUser";
import { hashPassword } from "@/lib/auth/server/password";

const URI = "mongodb://localhost:27017/tracker_parity";
const NAME = "tracker_parity";
const EMAIL = "parity-admin@parity.test";

/**
 * Creates the parity admin when missing. When it already exists (a database not reset since an
 * earlier run), its password is replaced: the earlier one was never kept anywhere.
 */
async function preparedAdmin(password: string): Promise<void> {
  await mongoose.connect(URI, { serverSelectionTimeoutMS: 5000 });
  try {
    const actual = mongoose.connection.db?.databaseName;
    if (actual !== NAME) throw new Error(`Refusing database ${JSON.stringify(actual)}: parity sign-in uses only ${NAME}`);
    await AuthUser.createIndexes();
    const passwordHash = await hashPassword(password);
    const existing = await AuthUser.findOne({ email: EMAIL });
    if (existing) {
      await AuthUser.updateOne({ _id: existing._id }, { $set: { passwordHash, role: "admin" }, $unset: { disabledAt: 1 } });
    } else {
      await AuthUser.create({
        email: EMAIL,
        name: "Parity admin",
        passwordHash,
        role: "admin",
        passwordChangedAt: new Date(),
        recoveryCodes: [],
      });
    }
  } finally {
    await mongoose.disconnect();
  }
}

/** Signs in as the parity admin; the headers carry the session cookie and this app's origin. */
export async function signInForParity(base: string): Promise<{ headers: Record<string, string> }> {
  const origin = new URL(base).origin;
  const password = randomBytes(32).toString("base64url");
  await preparedAdmin(password);

  const res = await fetch(`${origin}/api/auth/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email: EMAIL, password }),
  });
  if (res.status !== 200) {
    // The body is a fixed message (never the password); the status says enough
    throw new Error(`Parity sign-in failed with status ${res.status}; is the server on ${NAME}?`);
  }
  const pair = res.headers.getSetCookie().map((c) => c.split(";")[0].trim()).find((c) => c.includes("="));
  if (!pair) throw new Error("Parity sign-in answered 200 without a session cookie");
  return { headers: { Cookie: pair, Origin: origin } };
}
