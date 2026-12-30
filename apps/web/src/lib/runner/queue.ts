import type { JsonValue } from "@repo/engine/graph";
import { and, count, eq, inArray } from "drizzle-orm";

import { env } from "~/env";
import { billableOwnerOf, insertBillableRun, sendsUsageEvents } from "~/lib/billing/limits";
import { kickUsageEvents } from "~/lib/billing/usage-events";
import { deleteRunFiles } from "~/lib/binary-data/run-files";
import { db } from "~/lib/db";
import { run } from "~/lib/db/schema";
import type { RunTrigger } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { isUnfinished } from "~/lib/runs/unfinished";
import { toRunView } from "~/lib/runs/views";

import { publishRunEvent } from "./events";
import { hasInlineFile, withExpiredFiles } from "./file-data";
import { armTestListener, finishHeldRequest } from "./held-requests";
import { runnerState } from "./state";
import { deleteCheckpoint, wakeParent } from "./waits";
import { kickWorker } from "./worker";

export type EnqueueInput = {
  workflowId: string;
  projectId: string;
  snapshotId: string;
  trigger: RunTrigger;
  triggerNodeId: string;
  input: JsonValue;
  parentRunId?: string;
  sourceRunId?: string;
};

export async function enqueueRunWithId(id: string, input: EnqueueInput) {
  const owner = input.parentRunId ? null : await billableOwnerOf(input.projectId);
  const values = {
    id,
    workflowId: input.workflowId,
    projectId: input.projectId,
    snapshotId: input.snapshotId,
    trigger: input.trigger,
    triggerNodeId: input.triggerNodeId,
    parentRunId: input.parentRunId,
    sourceRunId: input.sourceRunId,
    input: input.input,
  };
  if (owner) await insertBillableRun(owner, values);
  else await db.insert(run).values(values);
  kickWorker();
  if (owner && sendsUsageEvents(owner)) kickUsageEvents();
  return id;
}

export async function enqueueRun(input: EnqueueInput): Promise<string> {
  return enqueueRunWithId(uuidv7(), input);
}

export async function hasQueueRoom(workflowId: string) {
  return (await queueRoomOf(workflowId)) > 0;
}

export async function queueRoomOf(workflowId: string) {
  const [queued] = await db
    .select({ total: count() })
    .from(run)
    .where(and(eq(run.workflowId, workflowId), isUnfinished, eq(run.status, "queued")));
  return env.MAX_QUEUED_RUNS_PER_WORKFLOW - (queued?.total ?? 0);
}

const admissions = new Map<string, Promise<unknown>>();

// Requests for one workflow take turns, so two of them cannot both take the last place in the queue.
export function enqueueIfRoom(id: string, input: EnqueueInput) {
  const previous = admissions.get(input.workflowId) ?? Promise.resolve();
  const admitted = previous.then(async () => {
    if (!(await hasQueueRoom(input.workflowId))) return false;
    await enqueueRunWithId(id, input);
    return true;
  });
  const settled = admitted
    .catch(() => undefined)
    .finally(() => {
      if (admissions.get(input.workflowId) === settled) admissions.delete(input.workflowId);
    });
  admissions.set(input.workflowId, settled);
  return admitted;
}

export async function cancelRun(runId: string): Promise<void> {
  const controller = runnerState.active.get(runId);
  if (controller) {
    controller.abort("canceled");
    return;
  }
  // The worker can be starting this run right now. Whatever it starts from here on sees this and stops.
  runnerState.stopping.add(runId);
  const [canceled] = await db
    .update(run)
    .set({ status: "canceled", finishedAt: new Date(), waitUntil: null })
    .where(and(eq(run.id, runId), inArray(run.status, ["queued", "waiting"])))
    .returning();
  if (!canceled) {
    const [current] = await db.select({ status: run.status }).from(run).where(eq(run.id, runId));
    if (current?.status !== "running") runnerState.stopping.delete(runId);
    return;
  }
  runnerState.stopping.delete(runId);
  const input = canceled.input ?? null;
  if (hasInlineFile(input)) {
    await db
      .update(run)
      .set({ input: withExpiredFiles(input) })
      .where(eq(run.id, runId));
  }
  publishRunEvent(runId, { type: "finished", run: toRunView(canceled) });
  finishHeldRequest(runId, "canceled");
  await deleteCheckpoint(runId);
  const children = await db
    .select({ id: run.id })
    .from(run)
    .where(and(eq(run.parentRunId, runId), inArray(run.status, ["queued", "running", "waiting"])));
  for (const child of children) await cancelRun(child.id);
  if (canceled.parentRunId) {
    await wakeParent(canceled);
  } else {
    await deleteRunFiles({ projectId: canceled.projectId, runId }).catch((error: unknown) => {
      console.error(`Could not delete the files of run ${runId}`, error);
    });
  }
}

export async function waitForTestWebhook(token: string, timeoutMs: number): Promise<string | null> {
  return armTestListener(token, timeoutMs);
}
