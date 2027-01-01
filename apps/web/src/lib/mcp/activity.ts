import { and, desc, eq, lt } from "drizzle-orm";

import { db } from "~/lib/db";
import { mcpActivity, oauthClient, project, run, workflow } from "~/lib/db/schema";
import type { McpActivityStatus } from "~/lib/db/schema";
import { uuidPattern, uuidv7 } from "~/lib/id";

export const assistantClientId = "chainos-assistant";

const maxArgumentChars = 4000;
const redactedFields: Record<string, string[]> = {
  set_secret: ["value"],
  set_secrets: ["secrets"],
  install_plugin: ["values"],
  update_plugin: ["values"],
};

export function hideSecretArguments(tool: string, args: Record<string, unknown>) {
  const hidden = new Set(redactedFields[tool]);
  return Object.fromEntries(
    Object.entries(args).map(([name, value]) => [name, hidden.has(name) ? "[hidden]" : value]),
  );
}

function redactArguments(tool: string, args: Record<string, unknown>) {
  const text = JSON.stringify(hideSecretArguments(tool, args));
  if (text.length <= maxArgumentChars) return JSON.parse(text);
  return { truncated: true, preview: text.slice(0, maxArgumentChars) };
}

async function projectIdOf(userId: string, args: Record<string, unknown>) {
  const { projectId, project: projectRef, workflowId, runId } = args;
  if (typeof projectId === "string" && uuidPattern.test(projectId)) return projectId;
  if (typeof projectRef === "string") {
    const [found] = await db
      .select({ id: project.id })
      .from(project)
      .where(
        and(
          eq(project.ownerId, userId),
          uuidPattern.test(projectRef) ? eq(project.id, projectRef) : eq(project.slug, projectRef),
        ),
      );
    return found?.id ?? null;
  }
  if (typeof workflowId === "string") {
    const [found] = await db
      .select({ id: workflow.projectId })
      .from(workflow)
      .innerJoin(project, eq(project.id, workflow.projectId))
      .where(and(eq(workflow.id, workflowId), eq(project.ownerId, userId)));
    return found?.id ?? null;
  }
  if (typeof runId === "string") {
    const [found] = await db
      .select({ id: run.projectId })
      .from(run)
      .innerJoin(project, eq(project.id, run.projectId))
      .where(and(eq(run.id, runId), eq(project.ownerId, userId)));
    return found?.id ?? null;
  }
  return null;
}

export async function recordActivity(entry: {
  userId: string;
  clientId: string;
  tool: string;
  args: Record<string, unknown>;
  status: McpActivityStatus;
  error: string | null;
  durationMs: number;
}) {
  await db.insert(mcpActivity).values({
    id: uuidv7(),
    userId: entry.userId,
    clientId: entry.clientId,
    tool: entry.tool,
    projectId: await projectIdOf(entry.userId, entry.args),
    status: entry.status,
    error: entry.error,
    arguments: redactArguments(entry.tool, entry.args),
    durationMs: entry.durationMs,
  });
}

export async function pruneActivity(userId: string, before: Date) {
  await db
    .delete(mcpActivity)
    .where(and(eq(mcpActivity.userId, userId), lt(mcpActivity.createdAt, before)));
}

export async function listActivity(userId: string, limit: number) {
  const rows = await db
    .select({
      id: mcpActivity.id,
      clientId: mcpActivity.clientId,
      tool: mcpActivity.tool,
      status: mcpActivity.status,
      error: mcpActivity.error,
      durationMs: mcpActivity.durationMs,
      createdAt: mcpActivity.createdAt,
      projectName: project.name,
      clientName: oauthClient.name,
    })
    .from(mcpActivity)
    .leftJoin(project, eq(project.id, mcpActivity.projectId))
    .leftJoin(oauthClient, eq(oauthClient.clientId, mcpActivity.clientId))
    .where(eq(mcpActivity.userId, userId))
    .orderBy(desc(mcpActivity.id))
    .limit(limit);
  return rows.map((row) => ({
    ...row,
    clientName: row.clientId === assistantClientId ? "Chainos assistant" : row.clientName,
    createdAt: row.createdAt.getTime(),
  }));
}
