import { and, avg, count, desc, eq, gte, inArray, isNotNull, isNull, sql } from "drizzle-orm";

import { db } from "~/lib/db";
import { billingUsage, project, run, workflow } from "~/lib/db/schema";
import type { RunStatus, RunTrigger } from "~/lib/db/schema";
import { isUnfinished } from "~/lib/runs/unfinished";

import { usageHistoryMonths, usageWindowDays } from "./plans";

const dayMs = 24 * 60 * 60 * 1000;

export type DailyRuns = { day: string; succeeded: number; failed: number; other: number };
export type MonthlyRuns = { period: string; runs: number };
export type TopWorkflow = {
  id: string;
  name: string;
  projectSlug: string;
  runs: number;
  failed: number;
};

export type UsageDetails = {
  totalWorkflows: number;
  activeWorkflows: number;
  runningNow: number;
  windowRuns: number;
  statuses: Record<RunStatus, number>;
  triggers: { trigger: RunTrigger; runs: number }[];
  daily: DailyRuns[];
  months: MonthlyRuns[];
  topWorkflows: TopWorkflow[];
  averageDurationMs: number | null;
};

function utcDayKey(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

function startOfUtcDay(time: number) {
  return new Date(`${utcDayKey(time)}T00:00:00.000Z`);
}

function recentPeriods(count: number) {
  const now = new Date();
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - index)));
    return date.toISOString().slice(0, 7);
  });
}

export async function getUsageDetails(userId: string): Promise<UsageDetails> {
  const since = startOfUtcDay(Date.now() - (usageWindowDays - 1) * dayMs);
  const owned = and(
    eq(project.ownerId, userId),
    isNull(project.deletedAt),
    isNull(workflow.deletedAt),
  );
  const inWindow = and(owned, gte(run.createdAt, since));
  const day = sql<string>`strftime('%Y-%m-%d', ${run.createdAt} / 1000, 'unixepoch')`;
  const periods = recentPeriods(usageHistoryMonths);

  const [workflows, running, statusRows, triggerRows, dailyRows, monthRows, topRows, duration] =
    await Promise.all([
      db
        .select({
          total: count(),
          active: sql<number>`coalesce(sum(${workflow.isActive}), 0)`,
        })
        .from(workflow)
        .innerJoin(project, eq(project.id, workflow.projectId))
        .where(owned),
      db
        .select({ total: count() })
        .from(run)
        .innerJoin(workflow, eq(workflow.id, run.workflowId))
        .innerJoin(project, eq(project.id, run.projectId))
        .where(and(owned, isUnfinished, eq(run.status, "running"))),
      db
        .select({ status: run.status, runs: count() })
        .from(run)
        .innerJoin(workflow, eq(workflow.id, run.workflowId))
        .innerJoin(project, eq(project.id, run.projectId))
        .where(inWindow)
        .groupBy(run.status),
      db
        .select({ trigger: run.trigger, runs: count() })
        .from(run)
        .innerJoin(workflow, eq(workflow.id, run.workflowId))
        .innerJoin(project, eq(project.id, run.projectId))
        .where(inWindow)
        .groupBy(run.trigger)
        .orderBy(desc(count())),
      db
        .select({ day, status: run.status, runs: count() })
        .from(run)
        .innerJoin(workflow, eq(workflow.id, run.workflowId))
        .innerJoin(project, eq(project.id, run.projectId))
        .where(inWindow)
        .groupBy(day, run.status),
      db
        .select({ period: billingUsage.period, runs: billingUsage.runs })
        .from(billingUsage)
        .where(and(eq(billingUsage.userId, userId), inArray(billingUsage.period, periods))),
      db
        .select({
          id: workflow.id,
          name: workflow.name,
          projectSlug: project.slug,
          runs: count(),
          failed: sql<number>`coalesce(sum(${run.status} = 'error'), 0)`,
        })
        .from(run)
        .innerJoin(workflow, eq(workflow.id, run.workflowId))
        .innerJoin(project, eq(project.id, run.projectId))
        .where(inWindow)
        .groupBy(workflow.id, workflow.name, project.slug)
        .orderBy(desc(count()))
        .limit(5),
      db
        .select({ value: avg(sql`${run.finishedAt} - ${run.startedAt}`) })
        .from(run)
        .innerJoin(workflow, eq(workflow.id, run.workflowId))
        .innerJoin(project, eq(project.id, run.projectId))
        .where(
          and(
            inWindow,
            isNotNull(run.startedAt),
            isNotNull(run.finishedAt),
            inArray(run.status, ["success", "error"]),
          ),
        ),
    ]);

  const statuses: Record<RunStatus, number> = {
    queued: 0,
    running: 0,
    waiting: 0,
    success: 0,
    error: 0,
    canceled: 0,
  };
  for (const row of statusRows) statuses[row.status] = row.runs;

  const dailyByKey = new Map<string, DailyRuns>();
  for (let index = 0; index < usageWindowDays; index++) {
    const key = utcDayKey(since.getTime() + index * dayMs);
    dailyByKey.set(key, { day: key, succeeded: 0, failed: 0, other: 0 });
  }
  for (const row of dailyRows) {
    const entry = dailyByKey.get(row.day);
    if (!entry) continue;
    if (row.status === "success") entry.succeeded += row.runs;
    else if (row.status === "error") entry.failed += row.runs;
    else entry.other += row.runs;
  }

  const monthRuns = new Map(monthRows.map((row) => [row.period, row.runs]));
  const averageDuration = duration[0]?.value;

  return {
    totalWorkflows: workflows[0]?.total ?? 0,
    activeWorkflows: Number(workflows[0]?.active ?? 0),
    runningNow: running[0]?.total ?? 0,
    windowRuns: statusRows.reduce((sum, row) => sum + row.runs, 0),
    statuses,
    triggers: triggerRows,
    daily: [...dailyByKey.values()],
    months: periods.map((period) => ({ period, runs: monthRuns.get(period) ?? 0 })),
    topWorkflows: topRows.map((row) => ({ ...row, failed: Number(row.failed) })),
    averageDurationMs:
      averageDuration === null || averageDuration === undefined ? null : Number(averageDuration),
  };
}
