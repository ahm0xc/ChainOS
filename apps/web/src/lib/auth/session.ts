import { notFound } from "@tanstack/react-router";
import { getRequestHeaders } from "@tanstack/react-start/server";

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

export async function requireUser() {
  const session = await auth.api.getSession({ headers: getRequestHeaders() });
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
