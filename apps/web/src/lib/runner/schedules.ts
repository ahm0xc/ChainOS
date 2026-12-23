import { registry as builtInRegistry } from "@repo/engine/registry";
import type { Registry } from "@repo/engine/registry";
import { nextRunsOf, pollScheduleOf, scheduleOf } from "@repo/engine/schedule";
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

import { pollKeyOf } from "./polls";
import { kickScheduler } from "./scheduler";

const maxSyncAttempts = 5;

type WantedSchedule = Schedule & { nodeId: string; pollKey: string | null };

async function publishedSchedulesOf(workflowId: string, registry: Registry) {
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
  const schedules = found.graph.nodes.flatMap((node): WantedSchedule[] => {
    const pollMinutes = registry.nodeOf(node.type)?.pollMinutes(node.config) ?? null;
    if (pollMinutes !== null) {
      return [{ nodeId: node.id, ...pollScheduleOf(pollMinutes), pollKey: pollKeyOf(node) }];
    }
    if (node.type !== "schedule_trigger") return [];
    try {
      return [{ nodeId: node.id, ...scheduleOf(node.config), pollKey: null }];
    } catch {
      return [];
    }
  });
  return { plan: found.plan, schedules };
}

function isSame(a: Schedule, b: Schedule) {
  return a.cron === b.cron && a.timezone === b.timezone;
}

async function syncSchedule(workflowId: string, item: WantedSchedule, plan: PlanId | null) {
  const { pollKey, ...schedule } = item;
  for (let attempt = 0; attempt < maxSyncAttempts; attempt++) {
    const [current] = await db
      .select()
      .from(workflowSchedule)
      .where(
        and(eq(workflowSchedule.workflowId, workflowId), eq(workflowSchedule.nodeId, item.nodeId)),
      );
    const pollChanged = (current?.poll?.key ?? null) !== pollKey;
    if (current && isSame(current, item) && !pollChanged) return;
    const now = new Date();
    const [cronNext] = nextRunsOf(item, now, 1);
    if (!cronNext) return;
    // A new or changed poll trigger is checked right away so its starting point is recorded at publish time.
    const nextRunAt =
      pollKey && pollChanged
        ? now
        : current?.lastRunAt
          ? clampScheduleTime(item, cronNext, current.lastRunAt, plan)
          : cronNext;
    const poll = pollKey ? { key: pollKey, state: null, error: null } : null;
    // Writing only over the row we read keeps a scheduler claim in between from being undone.
    const written = current
      ? await db
          .update(workflowSchedule)
          .set({
            cron: item.cron,
            timezone: item.timezone,
            nextRunAt,
            ...(pollChanged ? { poll } : {}),
          })
          .where(
            and(
              eq(workflowSchedule.id, current.id),
              eq(workflowSchedule.nextRunAt, current.nextRunAt),
            ),
          )
          .returning({ id: workflowSchedule.id })
      : await db
          .insert(workflowSchedule)
          .values({ id: uuidv7(), workflowId, ...schedule, nextRunAt, poll })
          .onConflictDoNothing()
          .returning({ id: workflowSchedule.id });
    if (written.length > 0) return;
  }
  throw new Error("The schedule kept changing while it was being saved. Try again.");
}

export async function syncSchedules(workflowId: string, registry: Registry = builtInRegistry) {
  const { plan, schedules: wanted } = await publishedSchedulesOf(workflowId, registry);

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
      poll: workflowSchedule.poll,
    })
    .from(workflowSchedule)
    .where(eq(workflowSchedule.workflowId, workflowId));
  return rows.map(({ poll, ...row }) => ({
    ...row,
    kind: poll ? ("poll" as const) : ("schedule" as const),
    nextRunAt: row.nextRunAt.toISOString(),
    lastRunAt: row.lastRunAt?.toISOString() ?? null,
    ...(poll ? { lastError: poll.error } : {}),
  }));
}
