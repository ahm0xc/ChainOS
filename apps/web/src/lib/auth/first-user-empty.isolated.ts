import { beforeAll, expect, test } from "bun:test";

import "~/lib/runner/test-database";

const { count, eq } = await import("drizzle-orm");
const { auth } = await import("~/lib/auth");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { isSignUpOpen } = await import("./signup-mode");

const password = "password1";

beforeAll(async () => {
  process.env.SIGNUP_MODE = "first-user";
  await applyMigrations();
});

async function userCount() {
  const [row] = await db.select({ total: count() }).from(schema.user);
  return row?.total ?? 0;
}

async function signUp(email: string) {
  return auth.api.signUpEmail({
    body: { name: "Test", email, password },
  });
}

async function clearAccounts() {
  await db.delete(schema.session);
  await db.delete(schema.account);
  await db.delete(schema.project);
  await db.delete(schema.user);
}

test("first-user allows the first account on an empty database, then closes", async () => {
  expect(await userCount()).toBe(0);
  expect(await isSignUpOpen()).toBe(true);

  const email = `first-open-${uuidv7()}@example.com`;
  const created = await signUp(email);
  expect(created.user.email).toBe(email);
  expect(await userCount()).toBe(1);
  expect(await isSignUpOpen()).toBe(false);

  const second = `first-closed-${uuidv7()}@example.com`;
  await expect(signUp(second)).rejects.toThrow();
  const [row] = await db.select().from(schema.user).where(eq(schema.user.email, second)).limit(1);
  expect(row).toBeUndefined();
  expect(await userCount()).toBe(1);
});

test("two first-user sign-ups racing on an empty database create one account", async () => {
  await clearAccounts();
  expect(await userCount()).toBe(0);
  expect(await isSignUpOpen()).toBe(true);

  const first = `race-a-${uuidv7()}@example.com`;
  const second = `race-b-${uuidv7()}@example.com`;
  const results = await Promise.allSettled([signUp(first), signUp(second)]);
  expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
  expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  expect(await userCount()).toBe(1);
});
