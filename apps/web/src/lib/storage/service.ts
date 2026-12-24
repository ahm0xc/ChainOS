import type { JsonValue } from "@repo/engine/graph";
import { and, eq, gt, sql } from "drizzle-orm";

import { ownedProject } from "~/lib/access";
import { db } from "~/lib/db";
import { storageEntry } from "~/lib/db/schema";

import { maxStoredValueBytes } from "./schemas";
import type { SetStorageValueInput } from "./schemas";

export async function listStorageEntries(userId: string, projectId: string) {
  const owner = await ownedProject(userId, projectId);
  const rows = await db
    .select()
    .from(storageEntry)
    .where(eq(storageEntry.projectId, owner.id))
    .orderBy(storageEntry.key)
    .limit(500);
  return rows.map((row) => ({
    key: row.key,
    preview: JSON.stringify(row.value ?? null).slice(0, 200),
    updatedAt: row.updatedAt.getTime(),
  }));
}

export async function listStorageKeys(
  userId: string,
  input: { projectId: string; prefix?: string; cursor?: string; limit: number },
) {
  const owner = await ownedProject(userId, input.projectId);
  const rows = await db
    .select({ key: storageEntry.key, value: storageEntry.value, updatedAt: storageEntry.updatedAt })
    .from(storageEntry)
    .where(
      and(
        eq(storageEntry.projectId, owner.id),
        input.prefix
          ? sql`substr(${storageEntry.key}, 1, ${[...input.prefix].length}) = ${input.prefix}`
          : undefined,
        input.cursor ? gt(storageEntry.key, input.cursor) : undefined,
      ),
    )
    .orderBy(storageEntry.key)
    .limit(input.limit + 1);
  const page = rows.slice(0, input.limit);
  return {
    entries: page.map((row) => ({
      key: row.key,
      preview: JSON.stringify(row.value ?? null).slice(0, 200),
      updatedAt: row.updatedAt.getTime(),
    })),
    nextCursor: rows.length > input.limit ? (page.at(-1)?.key ?? null) : null,
  };
}

export async function getStorageValue(userId: string, projectId: string, key: string) {
  const owner = await ownedProject(userId, projectId);
  const [entry] = await db
    .select({ value: storageEntry.value, updatedAt: storageEntry.updatedAt })
    .from(storageEntry)
    .where(and(eq(storageEntry.projectId, owner.id), eq(storageEntry.key, key)));
  if (!entry) return null;
  return { key, value: entry.value ?? null, updatedAt: entry.updatedAt.getTime() };
}

export async function setStorageValue(userId: string, input: SetStorageValueInput) {
  const owner = await ownedProject(userId, input.projectId);
  const value: JsonValue = input.value;
  if (JSON.stringify(value ?? null).length > maxStoredValueBytes) {
    throw new Error("A stored value can be at most 256 KB.");
  }
  const [saved] = await db
    .insert(storageEntry)
    .values({ projectId: owner.id, key: input.key, value })
    .onConflictDoUpdate({
      target: [storageEntry.projectId, storageEntry.key],
      set: { value, updatedAt: new Date() },
    })
    .returning({ updatedAt: storageEntry.updatedAt });
  return { updatedAt: saved.updatedAt.getTime() };
}

export async function deleteStorageEntry(userId: string, projectId: string, key: string) {
  const owner = await ownedProject(userId, projectId);
  await db
    .delete(storageEntry)
    .where(and(eq(storageEntry.projectId, owner.id), eq(storageEntry.key, key)));
}
