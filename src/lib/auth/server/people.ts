// Admin views and actions over people: the list, disable, enable, and the audit trail.
import AuthEvent from "@/models/auth/AuthEvent";
import AuthToken from "@/models/auth/AuthToken";
import AuthUser from "@/models/auth/AuthUser";
import { NOT_FOUND, disableProblem, isObjectId, refuse, type Outcome } from "./account-rules";
import { recordEvent } from "./events";
import type { SessionUser } from "./guard-rules";
import { endOtherSessions } from "./sessions";

export type PersonSummary = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "member";
  disabledAt?: Date;
  createdAt: Date;
};

export async function listUsers(): Promise<PersonSummary[]> {
  const users = await AuthUser.find({}).select("email name role disabledAt createdAt").sort({ createdAt: 1, _id: 1 }).lean();
  return users.map((u) => ({
    id: String(u._id),
    email: u.email,
    name: u.name,
    role: u.role,
    disabledAt: u.disabledAt ?? undefined,
    createdAt: u.createdAt,
  }));
}

const ENABLED_ADMIN = { role: "admin" as const, disabledAt: { $exists: false } };

/**
 * Disables a person: sets disabledAt, ends all their sessions and deletes their unused reset links.
 * Not yourself, and never the last enabled admin. Two admins disabling each other at once cannot
 * both win: after the write the enabled admins are counted again, and a write that left none is undone.
 */
export async function disableUser(request: Request, admin: SessionUser, userId: string, now: Date): Promise<Outcome> {
  if (!isObjectId(userId)) return refuse(NOT_FOUND);
  const target = await AuthUser.findById(userId).select("email role disabledAt").lean();
  if (!target) return refuse(NOT_FOUND);
  const enabledAdmins = target.role === "admin" ? await AuthUser.countDocuments(ENABLED_ADMIN) : 0;
  const problem = disableProblem({ id: String(target._id), role: target.role, disabledAt: target.disabledAt }, admin, enabledAdmins);
  if (problem) return refuse(problem);

  const written = await AuthUser.updateOne({ _id: userId, disabledAt: { $exists: false } }, { $set: { disabledAt: now } });
  if (written.modifiedCount === 1 && target.role === "admin" && (await AuthUser.countDocuments(ENABLED_ADMIN)) === 0) {
    await AuthUser.updateOne({ _id: userId, disabledAt: now }, { $unset: { disabledAt: "" } });
    return refuse({ status: 400, error: "At least one admin must stay enabled" });
  }

  await endOtherSessions(userId, null);
  await AuthToken.deleteMany({ kind: "reset", userId, usedAt: { $exists: false } });
  await recordEvent("user_disabled", request, { userId: admin.id, email: target.email });
  return { kind: "ok" };
}

/** Enables a disabled person. They sign in again with their password. */
export async function enableUser(request: Request, admin: SessionUser, userId: string): Promise<Outcome> {
  if (!isObjectId(userId)) return refuse(NOT_FOUND);
  const user = await AuthUser.findOneAndUpdate({ _id: userId }, { $unset: { disabledAt: "" } }).select("email").lean();
  if (!user) return refuse(NOT_FOUND);
  await recordEvent("user_enabled", request, { userId: admin.id, email: user.email });
  return { kind: "ok" };
}

export type EventSummary = { kind: string; email?: string; userId?: string; address?: string; userAgent?: string; at: Date };

/** The newest 100 audit events. */
export async function listEvents(): Promise<EventSummary[]> {
  const events = await AuthEvent.find({}).select("kind email userId address userAgent at").sort({ at: -1, _id: -1 }).limit(100).lean();
  return events.map((e) => ({
    kind: e.kind,
    email: e.email ?? undefined,
    userId: e.userId ?? undefined,
    address: e.address ?? undefined,
    userAgent: e.userAgent ?? undefined,
    at: e.at,
  }));
}
