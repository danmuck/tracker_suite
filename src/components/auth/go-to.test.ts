import { test } from "node:test";
import assert from "node:assert/strict";
import { RequestError } from "@/lib/data/request-error";
import { failureMessage, isInvalidLink, isSignedOut } from "./go-to";

const UNREACHABLE = "Could not reach the server. Try again.";

function throttled(seconds?: number): RequestError {
  const err = new RequestError("Too many attempts. Try again later.", 429);
  if (seconds !== undefined) err.retryAfterSeconds = seconds;
  return err;
}

test("a 429 names the wait in whole minutes, rounded up, at least one", () => {
  assert.equal(failureMessage(throttled(60)), "Too many attempts. Try again in 1 minute.");
  assert.equal(failureMessage(throttled(5)), "Too many attempts. Try again in 1 minute.");
  assert.equal(failureMessage(throttled(0)), "Too many attempts. Try again in 1 minute.");
  assert.equal(failureMessage(throttled(61)), "Too many attempts. Try again in 2 minutes.");
  assert.equal(failureMessage(throttled(3600)), "Too many attempts. Try again in 60 minutes.");
  assert.equal(failureMessage(throttled()), "Too many attempts. Try again later.");
});

test("a 400 or 401 shows the server's message", () => {
  assert.equal(failureMessage(new RequestError("That email and code do not match", 400)), "That email and code do not match");
  assert.equal(failureMessage(new RequestError("Email or password is incorrect", 401)), "Email or password is incorrect");
});

test("a server error never shows its status", () => {
  assert.equal(failureMessage(new RequestError("Request failed: 500", 500)), UNREACHABLE);
  assert.equal(failureMessage(new RequestError("Something went wrong", 500)), UNREACHABLE);
  assert.equal(failureMessage(new RequestError("Request failed: 502", 502)), UNREACHABLE);
});

test("no answer at all is a network failure", () => {
  assert.equal(failureMessage(new TypeError("Failed to fetch")), UNREACHABLE);
  assert.equal(failureMessage(new Error("boom")), UNREACHABLE);
  assert.equal(failureMessage("nope"), UNREACHABLE);
  assert.equal(failureMessage(undefined), UNREACHABLE);
});

test("only the fixed 400 marks an invite or reset link as not valid", () => {
  assert.equal(isInvalidLink(new RequestError("This link is not valid or has expired", 400)), true);
  assert.equal(isInvalidLink(new RequestError("Use at least 12 characters", 400)), false);
  assert.equal(isInvalidLink(new RequestError("This link is not valid or has expired", 500)), false);
  assert.equal(isInvalidLink(new Error("This link is not valid or has expired")), false);
});

test("only a 401 Sign in required means the session is gone", () => {
  assert.equal(isSignedOut(new RequestError("Sign in required", 401)), true);
  // a wrong password is a 401 too, but the session is still there
  assert.equal(isSignedOut(new RequestError("Email or password is incorrect", 401)), false);
  assert.equal(isSignedOut(new RequestError("Confirm your password to continue", 403, "reauth")), false);
  assert.equal(isSignedOut(new RequestError("Something went wrong", 500)), false);
  assert.equal(isSignedOut(new TypeError("Failed to fetch")), false);
});
