import { registry as builtInRegistry } from "@repo/engine/registry";
import type { Registry } from "@repo/engine/registry";
import { nextRunsOf, schedulePayloadOf } from "@repo/engine/schedule";
import type { Schedule } from "@repo/engine/schedule";
import { and, asc, eq, lte, min, sql } from "drizzle-orm";

import { env } from "~/env";
import { clampScheduleTime, isRunLimitError } from "~/lib/billing/limits";
import { db } from "~/lib/db";
import { billingAccount, project, run, workflow, workflowSchedule } from "~/lib/db/schema";
import { isUnfinished } from "~/lib/runs/unfinished";

import { firePoll } from "./polls";
import { enqueueRun, hasQueueRoom } from "./queue";
import { runnerState } from "./state";
import { nextWaitAt, resumeDueWaits } from "./waits";

const longestSleepMs = 30_000;
const batchSize = 100;
const poolSize = 10;

function nextRunAfter(schedule: Schedule, now: Date) {
  try {
    return nextRunsOf(schedule, now, 1)[0] ?? null;
  } catch {
    return null;
  }
}

// The plus keeps SQLite off run_workflow_idx, which would read every finished run of the workflow
// to find that none is pending. It reads the few unfinished runs through run_unfinished_idx instead.
export function pendingScheduleRun(workflowId: string, nodeId: string) {
  return db
    .select({ id: run.id })
    .from(run)
    .where(
      and(
        isUnfinished,
        sql`+${run.workflowId} = ${workflowId}`,
        eq(run.trigger, "schedule"),
        eq(run.triggerNodeId, nodeId),
      ),
    )
    .limit(1);
}

async function hasRoomFor(workflowId: string, nodeId: string) {
  const [pending] = await pendingScheduleRun(workflowId, nodeId);
  if (pending) return false;
  return hasQueueRoom(workflowId);
}

const checking = new Set<string>();

// The scheduler passes waitForPolls false so that a slow server being checked cannot hold up schedules and waits.
export async function runDueSchedules(
  now = new Date(),
  registry: Registry = builtInRegistry,
  waitForPolls = true,
) {
  const due = await db
    .select({
      schedule: workflowSchedule,
      projectId: workflow.projectId,
      snapshotId: workflow.publishedSnapshotId,
      isActive: workflow.isActive,
      workflowDeletedAt: workflow.deletedAt,
      projectDeletedAt: project.deletedAt,
      plan: billingAccount.plan,
    })
    .from(workflowSchedule)
    .innerJoin(workflow, eq(workflow.id, workflowSchedule.workflowId))
    .innerJoin(project, eq(project.id, workflow.projectId))
    .leftJoin(billingAccount, eq(billingAccount.userId, project.ownerId))
    .where(lte(workflowSchedule.nextRunAt, now))
    .orderBy(asc(workflowSchedule.nextRunAt))
    .limit(batchSize);

  const polls: Promise<number>[] = [];

  async function start(row: (typeof due)[number]) {
    const { schedule } = row;
    const cronNext = nextRunAfter(schedule, now);
    const nextRunAt =
      cronNext && clampScheduleTime(schedule, cronNext, schedule.nextRunAt, row.plan);
    if (
      !row.snapshotId ||
      !row.isActive ||
      row.workflowDeletedAt ||
      row.projectDeletedAt ||
      !nextRunAt
    ) {
      await db.delete(workflowSchedule).where(eq(workflowSchedule.id, schedule.id));
      return false;
    }

    // Moving next_run_at only if it still holds the value we read lets exactly one server claim this slot.
    const claimed = await db
      .update(workflowSchedule)
      .set({ nextRunAt, lastRunAt: now })
      .where(
        and(
          eq(workflowSchedule.id, schedule.id),
          eq(workflowSchedule.nextRunAt, schedule.nextRunAt),
          eq(workflowSchedule.cron, schedule.cron),
          eq(workflowSchedule.timezone, schedule.timezone),
        ),
      )
      .returning({ id: workflowSchedule.id });
    if (claimed.length === 0) return false;
    if (schedule.poll) {
      if (checking.has(schedule.id)) return false;
      checking.add(schedule.id);
      const target = {
        schedule: { ...schedule, poll: schedule.poll },
        projectId: row.projectId,
        snapshotId: row.snapshotId,
      };
      polls.push(
        firePoll(target, registry)
          .catch((error: unknown) => {
            console.error(`Could not check the poll trigger ${schedule.nodeId}`, error);
            return 0;
          })
          .finally(() => checking.delete(schedule.id)),
      );
      return false;
    }
    if (!(await hasRoomFor(schedule.workflowId, schedule.nodeId))) return false;

    try {
      await enqueueRun({
        workflowId: schedule.workflowId,
        projectId: row.projectId,
        snapshotId: row.snapshotId,
        trigger: "schedule",
        triggerNodeId: schedule.nodeId,
        input: schedulePayloadOf(schedule, schedule.nextRunAt, now),
      });
    } catch (error) {
      if (isRunLimitError(error)) return false;
      throw error;
    }
    return true;
  }

  // Checking for room and adding the run are separate statements, so the schedules of one workflow
  // go one after another. Different workflows go side by side.
  const lanes = new Map<string, typeof due>();
  for (const row of due) {
    const lane = lanes.get(row.schedule.workflowId);
    if (lane) lane.push(row);
    else lanes.set(row.schedule.workflowId, [row]);
  }
  const waiting = [...lanes.values()];
  const failures: unknown[] = [];
  let started = 0;

  // After a failure nothing new is claimed, so what is left stays due for the next round, while
  // the schedules that are already claimed still get their run.
  async function work() {
    for (let lane = waiting.shift(); lane; lane = waiting.shift()) {
      for (const row of lane) {
        if (failures.length > 0) return;
        try {
          if (await start(row)) started++;
        } catch (error) {
          failures.push(error);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: poolSize }, work));
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "Several due schedules failed");
  if (waitForPolls) for (const count of await Promise.all(polls)) started += count;
  return { started, more: due.length === batchSize };
}

async function sleepUntilNextMs() {
  const [soonest] = await db.select({ at: min(workflowSchedule.nextRunAt) }).from(workflowSchedule);
  const times = [soonest?.at, await nextWaitAt()].flatMap((at) => (at ? [at.getTime()] : []));
  if (times.length === 0) return longestSleepMs;
  return Math.min(Math.max(Math.min(...times) - Date.now(), 0), longestSleepMs);
}

function arm(delayMs: number) {
  if (runnerState.schedulerTimer) clearTimeout(runnerState.schedulerTimer);
  runnerState.schedulerTimer = setTimeout(() => void tick(), delayMs);
  runnerState.schedulerTimer.unref?.();
}

async function tick() {
  runnerState.schedulerTimer = null;
  if (runnerState.scheduling) {
    runnerState.scheduleAgain = true;
    return;
  }
  runnerState.scheduling = true;
  let delayMs = longestSleepMs;
  try {
    let more = false;
    do {
      runnerState.scheduleAgain = false;
      const waits = await resumeDueWaits();
      more = (await runDueSchedules(new Date(), builtInRegistry, false)).more || waits.more;
    } while (more || runnerState.scheduleAgain);
    delayMs = await sleepUntilNextMs();
  } catch (error) {
    console.error("The scheduler could not start due runs", error);
  } finally {
    runnerState.scheduling = false;
  }
  if (!runnerState.schedulerTimer) arm(delayMs);
}

export function kickScheduler() {
  if (env.SCHEDULER !== "internal") return;
  arm(0);
}
