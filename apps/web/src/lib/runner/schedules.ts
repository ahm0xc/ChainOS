import { nextRunsOf, scheduleOf } from "@repo/engine/schedule";
import type { Schedule } from "@repo/engine/schedule";
import { and, eq, notInArray } from "drizzle-orm";

import { clampScheduleTime } from "~/lib/billing/limits";
import { db } from "~/lib/db";
import {
  billingAccount,
  project,
  workflow,
  workflowSchedule,
  workflowSnapshot,
} from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";

import { kickScheduler } from "./scheduler";

async function publishedSchedulesOf(workflowId: string) {
  const [found] = await db
    .select({
      isActive: workflow.isActive,
      workflowDeletedAt: workflow.deletedAt,
      projectDeletedAt: project.deletedAt,
      graph: workflowSnapshot.graph,
      plan: billingAccount.plan,
    })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .leftJoin(workflowSnapshot, eq(workflowSnapshot.id, workflow.publishedSnapshotId))
    .leftJoin(billingAccount, eq(billingAccount.userId, project.ownerId))
    .where(eq(workflow.id, workflowId));
  if (!found?.graph || !found.isActive || found.workflowDeletedAt || found.projectDeletedAt) {
    return { plan: null, schedules: [] };
  }
  const schedules = found.graph.nodes.flatMap((node) => {
    if (node.type !== "schedule_trigger") return [];
    try {
      return [{ nodeId: node.id, ...scheduleOf(node.config) }];
    } catch {
      return [];
    }
  });
  return { plan: found.plan, schedules };
}

function isSame(a: Schedule, b: Schedule) {
  return a.cron === b.cron && a.timezone === b.timezone;
}

export async function syncSchedules(workflowId: string) {
  const { plan, schedules: wanted } = await publishedSchedulesOf(workflowId);
  const existing = await db
    .select()
    .from(workflowSchedule)
    .where(eq(workflowSchedule.workflowId, workflowId));

  await db.delete(workflowSchedule).where(
    wanted.length > 0
      ? and(
          eq(workflowSchedule.workflowId, workflowId),
          notInArray(
            workflowSchedule.nodeId,
            wanted.map((item) => item.nodeId),
          ),
        )
      : eq(workflowSchedule.workflowId, workflowId),
  );

  const now = new Date();
  for (const item of wanted) {
    const current = existing.find((row) => row.nodeId === item.nodeId);
    if (current && isSame(current, item)) continue;
    const [cronNext] = nextRunsOf(item, now, 1);
    if (!cronNext) continue;
    const nextRunAt = current?.lastRunAt
      ? clampScheduleTime(cronNext, current.lastRunAt, plan)
      : cronNext;
    await db
      .insert(workflowSchedule)
      .values({ id: uuidv7(), workflowId, ...item, nextRunAt })
      .onConflictDoUpdate({
        target: [workflowSchedule.workflowId, workflowSchedule.nodeId],
        set: { cron: item.cron, timezone: item.timezone, nextRunAt },
      });
  }

  kickScheduler();
}

export async function syncSchedulesOfProject(projectId: string) {
  const rows = await db
    .select({ id: workflow.id })
    .from(workflow)
    .where(eq(workflow.projectId, projectId));
  for (const row of rows) await syncSchedules(row.id);
}

export async function liveSchedulesOf(workflowId: string) {
  const rows = await db
    .select({
      nodeId: workflowSchedule.nodeId,
      cron: workflowSchedule.cron,
      timezone: workflowSchedule.timezone,
      nextRunAt: workflowSchedule.nextRunAt,
      lastRunAt: workflowSchedule.lastRunAt,
    })
    .from(workflowSchedule)
    .where(eq(workflowSchedule.workflowId, workflowId));
  return rows.map((row) => ({
    ...row,
    nextRunAt: row.nextRunAt.toISOString(),
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
  }));
}
