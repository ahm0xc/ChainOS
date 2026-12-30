import { APIError } from "better-auth/api";
import { asc, count, eq } from "drizzle-orm";

import { env } from "~/env";
import { db } from "~/lib/db";
import { user } from "~/lib/db/auth-schema";

import { signupClosedMessage } from "./signup-closed-message";

export { signupClosedMessage };

export type SignupMode = "open" | "first-user" | "closed";

let hasAccountCache: boolean | undefined;

export function signupMode(): SignupMode {
  const raw = process.env.SIGNUP_MODE;
  if (raw === "first-user" || raw === "closed" || raw === "open") return raw;
  return env.SIGNUP_MODE;
}

export async function refreshSignupState() {
  const [row] = await db.select({ total: count() }).from(user);
  hasAccountCache = (row?.total ?? 0) > 0;
  return hasAccountCache;
}

export async function isSignUpOpen() {
  const mode = signupMode();
  if (mode === "open") return true;
  if (mode === "closed") return false;
  return !(await refreshSignupState());
}

export function methodSignUpDisabled() {
  const mode = signupMode();
  if (mode === "closed") return true;
  if (mode === "first-user") return hasAccountCache === true;
  return false;
}

export function signupClosedError() {
  return new APIError("FORBIDDEN", {
    code: "SIGNUP_CLOSED",
    message: signupClosedMessage,
  });
}

export async function assertSignUpAllowed() {
  if (!(await isSignUpOpen())) throw signupClosedError();
}

export async function rejectExtraFirstUser(userId: string) {
  if (signupMode() !== "first-user") return;
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .orderBy(asc(user.createdAt), asc(user.id));
  if (rows.length <= 1 || rows[0]?.id === userId) {
    hasAccountCache = rows.length > 0;
    return;
  }
  await db.delete(user).where(eq(user.id, userId));
  hasAccountCache = true;
  throw signupClosedError();
}

export async function shouldSendSignInCode(email: string) {
  if (await isSignUpOpen()) return true;
  const [existing] = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email.toLowerCase()))
    .limit(1);
  return Boolean(existing);
}
