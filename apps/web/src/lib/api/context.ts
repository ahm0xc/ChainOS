import { notFound } from "@tanstack/react-router";
import { and, eq, isNull } from "drizzle-orm";

import { ownedWorkflow } from "~/lib/access";
import type { VerifiedApiKey } from "~/lib/api-keys/service";
import { db } from "~/lib/db";
import { project, run, workflow } from "~/lib/db/schema";
import { resolveProject } from "~/lib/mcp/context";

export type ApiContext = VerifiedApiKey;

function assertProjectAllowed(context: ApiContext, projectId: string) {
  if (context.projectIds && !context.projectIds.has(projectId)) throw notFound();
}

export function allowedProjectIds(context: ApiContext) {
  return context.projectIds ? [...context.projectIds] : undefined;
}

export async function projectFor(context: ApiContext, ref: string) {
  const found = await resolveProject(context.userId, ref);
  assertProjectAllowed(context, found.id);
  return found;
}

export async function workflowFor(context: ApiContext, workflowId: string) {
  const found = await ownedWorkflow(context.userId, workflowId);
  assertProjectAllowed(context, found.project.id);
  return found;
}

export async function runFor(context: ApiContext, runId: string) {
  const [found] = await db
    .select({ id: run.id, projectId: run.projectId, workflowId: run.workflowId })
    .from(run)
    .innerJoin(project, eq(project.id, run.projectId))
    .innerJoin(workflow, eq(workflow.id, run.workflowId))
    .where(
      and(
        eq(run.id, runId),
        eq(project.ownerId, context.userId),
        isNull(project.deletedAt),
        isNull(workflow.deletedAt),
      ),
    );
  if (!found) throw notFound();
  assertProjectAllowed(context, found.projectId);
  return found;
}
