import { isNotFound } from "@tanstack/react-router";
import { eq } from "drizzle-orm";

import { ownedProject, ownedProjectBySlug } from "~/lib/access";
import { db } from "~/lib/db";
import { userSettings } from "~/lib/db/schema";
import { uuidPattern } from "~/lib/id";

import type { McpScope } from "./scopes";

export type McpContext = {
  userId: string;
  clientId: string;
  scopes: ReadonlySet<McpScope>;
  logActivity: () => Promise<boolean>;
};

export async function activityLogEnabled(userId: string) {
  const [row] = await db
    .select({ enabled: userSettings.mcpActivityLog })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return row?.enabled ?? true;
}

export function resolveProject(userId: string, ref: string) {
  return uuidPattern.test(ref) ? ownedProject(userId, ref) : ownedProjectBySlug(userId, ref);
}

export function errorMessage(error: unknown) {
  if (isNotFound(error)) {
    return "Not found. Check the id or slug; the list tools return the ones you can use.";
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export function toPlainJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null)) as T;
}

export function truncateJson(value: unknown, maxChars: number) {
  const text = JSON.stringify(value ?? null);
  if (text.length <= maxChars) return value ?? null;
  return { truncated: true, size: text.length, preview: text.slice(0, maxChars) };
}
