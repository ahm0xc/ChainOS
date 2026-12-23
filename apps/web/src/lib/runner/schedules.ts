import { nextRunsOf, scheduleOf } from "@repo/engine/schedule";
import type { Schedule } from "@repo/engine/schedule";
import { and, eq, notInArray } from "drizzle-orm";

import { clampScheduleTime } from "~/lib/billing/limits";
import type { PlanId } from "~/lib/billing/plans";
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

const maxSyncAttempts = 5;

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

async function syncSchedule(
  workflowId: string,
  item: Schedule & { nodeId: string },
  plan: PlanId | null,
) {
  for (let attempt = 0; attempt < maxSyncAttempts; attempt++) {
    const [current] = await db
      .select()
      .from(workflowSchedule)
      .where(
        and(eq(workflowSchedule.workflowId, workflowId), eq(workflowSchedule.nodeId, item.nodeId)),
      );
    if (current && isSame(current, item)) return;
    const [cronNext] = nextRunsOf(item, new Date(), 1);
    if (!cronNext) return;
    const nextRunAt = current?.lastRunAt
      ? clampScheduleTime(item, cronNext, current.lastRunAt, plan)
      : cronNext;
    // Writing only over the row we read keeps a scheduler claim in between from being undone.
    const written = current
      ? await db
          .update(workflowSchedule)
          .set({ cron: item.cron, timezone: item.timezone, nextRunAt })
          .where(
            and(
              eq(workflowSchedule.id, current.id),
              eq(workflowSchedule.nextRunAt, current.nextRunAt),
            ),
          )
          .returning({ id: workflowSchedule.id })
      : await db
          .insert(workflowSchedule)
          .values({ id: uuidv7(), workflowId, ...item, nextRunAt })
          .onConflictDoNothing()
          .returning({ id: workflowSchedule.id });
    if (written.length > 0) return;
  }
  throw new Error("The schedule kept changing while it was being saved. Try again.");
}

export async function syncSchedules(workflowId: string) {
  const { plan, schedules: wanted } = await publishedSchedulesOf(workflowId);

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

  for (const item of wanted) await syncSchedule(workflowId, item, plan);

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
