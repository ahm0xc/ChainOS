import { and, count, eq, gt, isNull, sql } from "drizzle-orm";

import { db } from "~/lib/db";
import { project, run, workflow } from "~/lib/db/schema";

export async function getOverview(userId: string) {
  const owned = and(
    eq(project.ownerId, userId),
    isNull(project.deletedAt),
    isNull(workflow.deletedAt),
  );
  const [workflows] = await db
    .select({
      total: count(),
      active: sql<number>`coalesce(sum(${workflow.isActive}), 0)`,
    })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(owned);
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [runs] = await db
    .select({
      total: count(),
      failed: sql<number>`coalesce(sum(${run.status} = 'error'), 0)`,
    })
    .from(run)
    .innerJoin(workflow, eq(workflow.id, run.workflowId))
    .innerJoin(project, eq(project.id, run.projectId))
    .where(and(owned, gt(run.createdAt, since)));
  return {
    workflows: workflows?.total ?? 0,
    activeWorkflows: Number(workflows?.active ?? 0),
    runsToday: runs?.total ?? 0,
    failedToday: Number(runs?.failed ?? 0),
  };
}
