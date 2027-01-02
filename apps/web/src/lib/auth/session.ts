import { notFound } from "@tanstack/react-router";
import { getRequest, getRequestHeaders } from "@tanstack/react-start/server";

import { adminPluginEnabled, auth } from "~/lib/auth";

// The admin plugin is only added when its key is set, so the session type does not carry role.
export function isAdminUser(user: object) {
  const role = "role" in user ? user.role : null;
  if (!adminPluginEnabled || typeof role !== "string") return false;
  return role
    .split(",")
    .map((role) => role.trim())
    .includes("admin");
}

const requestSessions = new WeakMap<Request, ReturnType<typeof auth.api.getSession>>();

// A page render calls several server functions on one request, and each of them checks
// the session. They share the first lookup instead of reading it again.
export function requestSession() {
  const request = getRequest();
  const known = requestSessions.get(request);
  if (known) return known;
  const session = auth.api.getSession({ headers: request.headers });
  requestSessions.set(request, session);
  return session;
}

export async function requireUser() {
  const session = await requestSession();
  if (!session) throw new Error("You are signed out. Sign in again to continue.");
  return session.user;
}

export async function requireAdmin() {
  const session = await auth.api.getSession({
    headers: getRequestHeaders(),
    query: { disableCookieCache: true },
  });
  if (!session) throw new Error("You are signed out. Sign in again to continue.");
  if (!isAdminUser(session.user)) throw notFound();
  return session.user;
}
