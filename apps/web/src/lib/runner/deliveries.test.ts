import { beforeAll, expect, setSystemTime, test } from "bun:test";

import "./test-database";

const { and, eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { claimDelivery, deliveryLifetimeMs, maxRememberedDeliveries, releaseDelivery } =
  await import("./deliveries");

const projectId = uuidv7();

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "delivery@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "delivery-test" });
});

test("a delivery is claimed once per trigger, even when two arrive together", async () => {
  const claims = await Promise.all([
    claimDelivery(projectId, "a", "Ev1"),
    claimDelivery(projectId, "a", "Ev1"),
  ]);
  expect(claims.sort()).toEqual([false, true]);
  expect(await claimDelivery(projectId, "b", "Ev1")).toBe(true);
  await releaseDelivery(projectId, "a", "Ev1");
  expect(await claimDelivery(projectId, "a", "Ev1")).toBe(true);
});

test("a delivery is forgotten after its lifetime", async () => {
  expect(await claimDelivery(projectId, "c", "Ev1")).toBe(true);
  setSystemTime(new Date(Date.now() + deliveryLifetimeMs + 1000));
  try {
    expect(await claimDelivery(projectId, "c", "Ev1")).toBe(true);
  } finally {
    setSystemTime();
  }
});

test("only the newest deliveries are remembered", async () => {
  const later = Date.now() + 60_000;
  await db.insert(schema.storageEntry).values({
    projectId,
    key: "webhook-deliveries:d",
    value: Array.from({ length: maxRememberedDeliveries }, (_, index) => [`old${index}`, later]),
  });
  await claimDelivery(projectId, "d", "new");
  const [entry] = await db
    .select({ value: schema.storageEntry.value })
    .from(schema.storageEntry)
    .where(
      and(
        eq(schema.storageEntry.projectId, projectId),
        eq(schema.storageEntry.key, "webhook-deliveries:d"),
      ),
    );
  const saved = entry?.value as [string, number][];
  expect(saved).toHaveLength(maxRememberedDeliveries);
  expect(saved[0]![0]).toBe("old1");
});
