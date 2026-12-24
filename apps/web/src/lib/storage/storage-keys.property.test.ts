import { beforeAll, expect, test } from "bun:test";

import * as fc from "fast-check";

import "~/lib/runner/test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { listStorageKeys } = await import("./service");

const userId = `storage-${uuidv7()}`;

beforeAll(async () => {
  await applyMigrations();
  await db.insert(schema.user).values({ id: userId, name: userId, email: `${userId}@example.com` });
});

test("a prefix finds exactly the keys that start with it, in any script and across pages", async () => {
  const text = fc
    .array(fc.constantFrom("a", "b", "%", "_", "é", "日", "😀", "👩‍👩‍👧"), { maxLength: 4 })
    .map((parts) => parts.join(""));
  await fc.assert(
    fc.asyncProperty(
      fc.uniqueArray(
        text.filter((key) => key.length > 0),
        { maxLength: 12 },
      ),
      text,
      fc.integer({ min: 1, max: 5 }),
      async (keys, prefix, limit) => {
        const projectId = uuidv7();
        await db
          .insert(schema.project)
          .values({ id: projectId, ownerId: userId, name: "Storage", slug: projectId });
        if (keys.length > 0) {
          await db
            .insert(schema.storageEntry)
            .values(keys.map((key) => ({ projectId, key, value: 1 })));
        }
        const found: string[] = [];
        let cursor: string | undefined;
        do {
          const page = await listStorageKeys(userId, { projectId, prefix, cursor, limit });
          found.push(...page.entries.map((entry) => entry.key));
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        expect(new Set(found).size).toBe(found.length);
        expect(found.sort()).toEqual(keys.filter((key) => key.startsWith(prefix)).sort());
      },
    ),
  );
});
