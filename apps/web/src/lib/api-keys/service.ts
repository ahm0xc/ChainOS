import { notFound } from "@tanstack/react-router";
import { and, count, desc, eq, inArray, isNull } from "drizzle-orm";

import { db } from "~/lib/db";
import { apiKey, project } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { isMcpScope } from "~/lib/mcp/scopes";
import type { McpScope } from "~/lib/mcp/scopes";

import { hashApiKey, looksLikeApiKey, newApiKey, previewOf } from "./keys";
import { apiKeyScopes, maxApiKeysPerUser } from "./schemas";
import type { CreateApiKeyInput } from "./schemas";

const lastUsedStepMs = 60_000;

export type VerifiedApiKey = {
  keyId: string;
  userId: string;
  scopes: ReadonlySet<McpScope>;
  projectIds: ReadonlySet<string> | null;
};

async function ownedProjectIds(userId: string, projectIds: string[]) {
  const unique = [...new Set(projectIds)];
  const rows = await db
    .select({ id: project.id })
    .from(project)
    .where(
      and(eq(project.ownerId, userId), isNull(project.deletedAt), inArray(project.id, unique)),
    );
  if (rows.length !== unique.length) {
    throw new Error("One of the chosen projects no longer exists. Reload and pick again.");
  }
  return unique;
}

export async function listApiKeys(userId: string) {
  const [keys, projects] = await Promise.all([
    db.select().from(apiKey).where(eq(apiKey.userId, userId)).orderBy(desc(apiKey.id)),
    db
      .select({ id: project.id, name: project.name })
      .from(project)
      .where(and(eq(project.ownerId, userId), isNull(project.deletedAt))),
  ]);
  const nameOf = new Map(projects.map((item) => [item.id, item.name]));
  const now = Date.now();
  return keys.map((key) => ({
    id: key.id,
    name: key.name,
    preview: key.preview,
    scopes: apiKeyScopes.filter((scope) => key.scopes.includes(scope)),
    projects:
      key.projectIds?.flatMap((id) => {
        const name = nameOf.get(id);
        return name === undefined ? [] : [{ id, name }];
      }) ?? null,
    expiresAt: key.expiresAt?.getTime() ?? null,
    isExpired: key.expiresAt !== null && key.expiresAt.getTime() <= now,
    lastUsedAt: key.lastUsedAt?.getTime() ?? null,
    createdAt: key.createdAt.getTime(),
  }));
}

export async function createApiKey(userId: string, input: CreateApiKeyInput) {
  if (input.expiresAt !== null && input.expiresAt <= Date.now()) {
    throw new Error("Pick an expiry date in the future.");
  }
  const [existing] = await db
    .select({ total: count() })
    .from(apiKey)
    .where(eq(apiKey.userId, userId));
  if ((existing?.total ?? 0) >= maxApiKeysPerUser) {
    throw new Error(
      `You can have up to ${maxApiKeysPerUser} API keys. Delete one you no longer use.`,
    );
  }
  const projectIds = input.projectIds ? await ownedProjectIds(userId, input.projectIds) : null;
  const key = newApiKey();
  const id = uuidv7();
  await db.insert(apiKey).values({
    id,
    userId,
    name: input.name,
    keyHash: await hashApiKey(key),
    preview: previewOf(key),
    scopes: [...new Set(input.scopes)],
    projectIds,
    expiresAt: input.expiresAt === null ? null : new Date(input.expiresAt),
  });
  return { id, name: input.name, key };
}

export async function deleteApiKey(userId: string, keyId: string) {
  const deleted = await db
    .delete(apiKey)
    .where(and(eq(apiKey.id, keyId), eq(apiKey.userId, userId)))
    .returning({ id: apiKey.id });
  if (deleted.length === 0) throw notFound();
}

export async function verifyApiKey(key: string): Promise<VerifiedApiKey | null> {
  if (!looksLikeApiKey(key)) return null;
  const [found] = await db
    .select()
    .from(apiKey)
    .where(eq(apiKey.keyHash, await hashApiKey(key)));
  if (!found) return null;
  const now = Date.now();
  if (found.expiresAt && found.expiresAt.getTime() <= now) return null;
  if (!found.lastUsedAt || now - found.lastUsedAt.getTime() >= lastUsedStepMs) {
    await db
      .update(apiKey)
      .set({ lastUsedAt: new Date(now) })
      .where(eq(apiKey.id, found.id))
      .catch((error: unknown) => {
        console.error("Could not record when an API key was used", error);
      });
  }
  return {
    keyId: found.id,
    userId: found.userId,
    scopes: new Set(found.scopes.filter(isMcpScope)),
    projectIds: found.projectIds ? new Set(found.projectIds) : null,
  };
}
