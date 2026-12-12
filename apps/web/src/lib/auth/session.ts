import { getRequestHeaders } from "@tanstack/react-start/server";

import { auth } from "~/lib/auth";

export async function requireUser() {
  const session = await auth.api.getSession({ headers: getRequestHeaders() });
  if (!session) throw new Error("You are signed out. Sign in again to continue.");
  return session.user;
}
