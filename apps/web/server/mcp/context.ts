import { eq } from "drizzle-orm";
import { isHamurError } from "hamur/server";

import type { McpScope } from "#shared/mcp/scopes.ts";

import { ownedProject, ownedProjectBySlug } from "../access";
import { db } from "../db/index";
import { userSettings } from "../db/schema";
import { uuidPattern } from "../id";

export type McpContext = {
  userId: string;
  clientId: string;
  scopes: ReadonlySet<McpScope>;
  logActivity: boolean;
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
  if (isHamurError(error, 404)) {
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
