import { afterAll, beforeAll, expect, test } from "bun:test";

import { installOf } from "@repo/engine/registry";

import "../runner/test-database";

const { env } = await import("~/env");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { decryptSecret } = await import("~/lib/crypto");
const { eq } = await import("drizzle-orm");
const { managedClientKeys, managedClientValues, withManagedClient } =
  await import("./managed-clients");
const { findOwnedPlugin, installedValuesOf, listPlugins, saveConnectedPlugin } =
  await import("./service");

const userId = uuidv7();
const projectId = uuidv7();

const configured = {
  PLUGIN_GOOGLE_CLIENT_ID: env.PLUGIN_GOOGLE_CLIENT_ID,
  PLUGIN_GOOGLE_CLIENT_SECRET: env.PLUGIN_GOOGLE_CLIENT_SECRET,
};

afterAll(() => {
  Object.assign(env, configured);
});

beforeAll(async () => {
  Object.assign(env, {
    PLUGIN_GOOGLE_CLIENT_ID: "managed-id.apps.googleusercontent.com",
    PLUGIN_GOOGLE_CLIENT_SECRET: "managed-secret-value",
  });
  await applyMigrations();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "managed@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "managed-client-test" });
});

test("lists the managed clients that have both variables", () => {
  expect(managedClientKeys()).toEqual(["google"]);
});

test("leaves values with their own client alone", () => {
  const values = { clientId: "own", clientSecret: "own-secret", refreshToken: "token" };
  expect(withManagedClient(values)).toEqual(values);
});

test("a managed plugin saves no client secret and reads it from the environment", async () => {
  const { id } = await saveConnectedPlugin({
    projectId,
    installedPluginId: null,
    plugin: "gmail",
    type: "account",
    name: "Gmail",
    values: {
      ...managedClientValues("google"),
      refreshToken: "refresh",
      account: "me@example.com",
    },
  });
  const [row] = await db
    .select()
    .from(schema.installedPlugin)
    .where(eq(schema.installedPlugin.id, id));
  expect(decryptSecret(row?.valuesEncrypted ?? "")).not.toContain("managed-secret-value");

  const hydrated = {
    clientId: "managed-id.apps.googleusercontent.com",
    clientSecret: "managed-secret-value",
    refreshToken: "refresh",
    account: "me@example.com",
  };
  expect(await installedValuesOf(projectId, installOf("gmail", "account") ?? null, id)).toEqual(
    hydrated,
  );
  const owned = await findOwnedPlugin(userId, id);
  expect(owned.values).toEqual(hydrated);
  expect(owned.managedClient).toBe("google");
  expect((await listPlugins(userId, projectId))[0]?.managed).toBe(true);
});
