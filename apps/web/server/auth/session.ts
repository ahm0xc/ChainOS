import { createError, useEvent } from "hamur/server";

import { auth } from "./index";

export function currentSession() {
  return auth.api.getSession({ headers: useEvent().request.headers });
}

export async function requireUser() {
  const session = await currentSession();
  if (!session)
    throw createError({ status: 401, message: "You are signed out. Sign in again to continue." });
  return session.user;
}
