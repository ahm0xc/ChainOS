import { beforeAll, expect, test } from "bun:test";

import "./test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { createProjectStorage } = await import("./host");

const projectId = uuidv7();

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "host@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "host-test" });
});

test("a full project takes no new keys but still updates the ones it has", async () => {
  const storage = createProjectStorage(projectId, 2);
  await storage.set("a", 1);
  await storage.increment("b", 1);
  await expect(storage.set("c", 1)).rejects.toThrow("at most 2 keys");
  await expect(storage.increment("c", 1)).rejects.toThrow("at most 2 keys");
  await storage.set("a", 2);
  expect(await storage.increment("b", 1)).toBe(2);
  expect(await storage.get("a")).toBe(2);
  await storage.delete("a");
  await storage.set("c", 3);
  expect(await storage.get("c")).toBe(3);
});
