import { and, count, eq, gt, gte, isNull, sql } from "drizzle-orm";

import { db } from "~/lib/db";
import { project, run, workflow } from "~/lib/db/schema";
import { smallestUuidv7At } from "~/lib/id";
import { listRuns } from "~/lib/runs/service";
import { listWorkflows } from "~/lib/workflows/service";

const recentRuns = 8;
const recentWorkflows = 6;

const day = 24 * 60 * 60 * 1000;

// A run's id is made by the app before the row is written, and created_at is set by the database
// when it is. The id can be older than created_at when a poll or webhook run waits for queue room,
// or when the two clocks differ, so the range of ids starts this much before the window does.
export const idLeadMargin = 60 * 60 * 1000;

function ownedBy(userId: string) {
  return and(eq(project.ownerId, userId), isNull(project.deletedAt), isNull(workflow.deletedAt));
}

// created_at has no index. The id bound lets run_project_idx skip the runs made before the window,
// and created_at still decides which of the remaining runs count.
export function runCountsSince(userId: string, since: Date) {
  return db
    .select({
      total: count(),
      failed: sql<number>`coalesce(sum(${run.status} = 'error'), 0)`,
    })
    .from(run)
    .innerJoin(workflow, eq(workflow.id, run.workflowId))
    .innerJoin(project, eq(project.id, run.projectId))
    .where(
      and(
        ownedBy(userId),
        gte(run.id, smallestUuidv7At(since.getTime() - idLeadMargin)),
        gt(run.createdAt, since),
      ),
    );
}

export async function getOverview(userId: string) {
  const workflowCounts = db
    .select({
      total: count(),
      active: sql<number>`coalesce(sum(${workflow.isActive}), 0)`,
    })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(ownedBy(userId));
  const runCounts = runCountsSince(userId, new Date(Date.now() - day));
  const [[workflows], [runs]] = await Promise.all([workflowCounts, runCounts]);
  return {
    workflows: workflows?.total ?? 0,
    activeWorkflows: Number(workflows?.active ?? 0),
    runsToday: runs?.total ?? 0,
    failedToday: Number(runs?.failed ?? 0),
  };
}

export async function getOverviewPage(userId: string) {
  const [overview, runs, workflows] = await Promise.all([
    getOverview(userId),
    listRuns(userId, {}, recentRuns),
    listWorkflows(userId, undefined, recentWorkflows),
  ]);
  return { overview, runs: runs.runs, workflows };
}
