import { APIError } from "better-auth/api";
import { eq } from "drizzle-orm";

import { env } from "~/env";
import { db } from "~/lib/db";
import { user } from "~/lib/db/auth-schema";

import { signupClosedMessage } from "./signup-closed-message";

export { signupClosedMessage };

export type SignupMode = "open" | "first-user" | "closed";

let hasAccountCache: boolean | undefined;
let firstUserCreate = Promise.resolve();
let releaseActiveFirstUserCreate = () => {};

export function signupMode(): SignupMode {
  const raw = process.env.SIGNUP_MODE;
  if (raw === "first-user" || raw === "closed" || raw === "open") return raw;
  return env.SIGNUP_MODE;
}

async function userTableHasAccount() {
  const [row] = await db.select({ id: user.id }).from(user).limit(1);
  hasAccountCache = Boolean(row);
  return hasAccountCache;
}

export async function isSignUpOpen() {
  const mode = signupMode();
  if (mode === "open") return true;
  if (mode === "closed") return false;
  return !(await userTableHasAccount());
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
  const mode = signupMode();
  if (mode === "open") return;
  if (mode === "closed") throw signupClosedError();
  if (await userTableHasAccount()) throw signupClosedError();
}

export async function holdFirstUserCreate() {
  if (signupMode() !== "first-user") return;
  let release = () => {};
  const previous = firstUserCreate;
  firstUserCreate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  releaseActiveFirstUserCreate = release;
}

export function releaseFirstUserCreate() {
  releaseActiveFirstUserCreate();
  releaseActiveFirstUserCreate = () => {};
}

export function markAccountCreated() {
  hasAccountCache = true;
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
