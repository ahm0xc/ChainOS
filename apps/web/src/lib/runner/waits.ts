import type { JsonValue, PendingWait, ResumeInput, RunInfo, RunJournal } from "@repo/engine";
import { and, asc, count, eq, lte, min } from "drizzle-orm";

import { env } from "~/env";
import { decryptSecret, encryptSecret, readSignedValue, signValue } from "~/lib/crypto";
import { db } from "~/lib/db";
import { run, runCheckpoint, workflow } from "~/lib/db/schema";
import { isFinished } from "~/lib/runs/types";
import { toRunView } from "~/lib/runs/views";

import { publishRunEvent } from "./events";
import { finishHeldRequest } from "./held-requests";
import { kickWorker } from "./worker";

type RunRow = typeof run.$inferSelect;

export type ChildOutcome = { output: JsonValue; error: string | null };

const maxCheckpointBytes = 5 * 1024 * 1024;
const batchSize = 100;

export function resumeTokenOf(runId: string) {
  return signValue(runId);
}

export function runIdOfResumeToken(token: string) {
  return readSignedValue(token);
}

export function runInfoOf(runId: string): RunInfo {
  const token = resumeTokenOf(runId);
  return {
    id: runId,
    resumeUrl: new URL(`/api/resume/${token}`, env.BETTER_AUTH_URL).toString(),
    resumeFormUrl: new URL(`/f/resume/${token}`, env.BETTER_AUTH_URL).toString(),
  };
}

export async function saveWait(
  row: RunRow,
  journal: RunJournal,
  wait: PendingWait,
): Promise<{ saved: RunRow } | { error: string }> {
  const state = JSON.stringify({ journal, wait });
  if (state.length > maxCheckpointBytes) {
    return {
      error:
        "The run holds more than 5 MB of step results, which is too much to pause. Keep less data in the steps before the Wait.",
    };
  }
  const [waiting] = await db
    .select({ total: count() })
    .from(run)
    .where(and(eq(run.workflowId, row.workflowId), eq(run.status, "waiting")));
  if ((waiting?.total ?? 0) >= env.MAX_WAITING_RUNS_PER_WORKFLOW) {
    return {
      error: `This workflow already has ${env.MAX_WAITING_RUNS_PER_WORKFLOW} waiting runs, which is the most allowed.`,
    };
  }
  const values = {
    nodeId: wait.nodeId,
    wait: wait.request,
    stateEncrypted: encryptSecret(state),
    payload: null,
  };
  const saved = await db.transaction(async (tx) => {
    await tx
      .insert(runCheckpoint)
      .values({ runId: row.id, ...values })
      .onConflictDoUpdate({ target: runCheckpoint.runId, set: values });
    const [updated] = await tx
      .update(run)
      .set({
        status: "waiting",
        waitUntil: wait.request.until === null ? null : new Date(wait.request.until),
      })
      .where(eq(run.id, row.id))
      .returning();
    return updated;
  });
  if (!saved) return { error: "The run could not be paused." };
  publishRunEvent(row.id, { type: "status", run: toRunView(saved) });
  finishHeldRequest(row.id, "waiting");
  return { saved };
}

export async function loadResume(runId: string): Promise<ResumeInput | null> {
  const [checkpoint] = await db
    .select({ stateEncrypted: runCheckpoint.stateEncrypted, payload: runCheckpoint.payload })
    .from(runCheckpoint)
    .where(eq(runCheckpoint.runId, runId));
  if (!checkpoint) return null;
  const state = JSON.parse(decryptSecret(checkpoint.stateEncrypted)) as {
    journal: RunJournal;
    wait: PendingWait;
  };
  return { ...state, payload: checkpoint.payload ?? null };
}

export async function deleteCheckpoint(runId: string) {
  await db.delete(runCheckpoint).where(eq(runCheckpoint.runId, runId));
}

export async function waitOf(runId: string) {
  const [found] = await db
    .select({ status: run.status, wait: runCheckpoint.wait, nodeId: runCheckpoint.nodeId })
    .from(run)
    .innerJoin(runCheckpoint, eq(runCheckpoint.runId, run.id))
    .where(eq(run.id, runId));
  return found?.status === "waiting" ? found : null;
}

export async function resumeRun(runId: string, payload: JsonValue) {
  const resumed = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(run)
      .set({ status: "queued", waitUntil: null })
      .where(and(eq(run.id, runId), eq(run.status, "waiting")))
      .returning();
    if (!claimed) return null;
    await tx.update(runCheckpoint).set({ payload }).where(eq(runCheckpoint.runId, runId));
    return claimed;
  });
  if (!resumed) return false;
  publishRunEvent(runId, { type: "status", run: toRunView(resumed) });
  kickWorker();
  return true;
}

export async function resumeDueWaits(now = new Date()) {
  const due = await db
    .select({ id: run.id, wait: runCheckpoint.wait })
    .from(run)
    .innerJoin(runCheckpoint, eq(runCheckpoint.runId, run.id))
    .where(and(eq(run.status, "waiting"), lte(run.waitUntil, now)))
    .orderBy(asc(run.waitUntil))
    .limit(batchSize);
  let resumed = 0;
  for (const row of due) {
    const resumedBy = row.wait.kind === "time" ? "time" : "timeout";
    if (await resumeRun(row.id, { resumedBy })) resumed++;
  }
  return { resumed, more: due.length === batchSize };
}

export async function nextWaitAt() {
  const [soonest] = await db
    .select({ at: min(run.waitUntil) })
    .from(run)
    .where(eq(run.status, "waiting"));
  return soonest?.at ?? null;
}

export function encryptOutcome(outcome: ChildOutcome) {
  const text = JSON.stringify(outcome);
  if (text.length <= maxCheckpointBytes) return encryptSecret(text);
  return encryptSecret(
    JSON.stringify({
      output: null,
      error: "It returned more than 5 MB, which is too much to hand back after a pause.",
    } satisfies ChildOutcome),
  );
}

async function outcomeOf(child: RunRow): Promise<ChildOutcome> {
  const outcome: ChildOutcome = child.outcomeEncrypted
    ? (JSON.parse(decryptSecret(child.outcomeEncrypted)) as ChildOutcome)
    : {
        output: null,
        error:
          child.status === "success" ? null : (child.error?.message ?? "The run was canceled."),
      };
  if (!outcome.error) return outcome;
  const [target] = await db
    .select({ name: workflow.name })
    .from(workflow)
    .where(eq(workflow.id, child.workflowId));
  return {
    output: outcome.output,
    error: `${target?.name ?? "The called workflow"} failed: ${outcome.error}`,
  };
}

// A run that called a workflow which then paused is paused too. This hands it the result once that workflow has ended.
// It runs both when the called workflow ends and when the caller pauses, because either can happen first.
export async function deliverOutcome(parentRunId: string, childRunId: string) {
  const [parent] = await db
    .select({ status: run.status, wait: runCheckpoint.wait })
    .from(run)
    .innerJoin(runCheckpoint, eq(runCheckpoint.runId, run.id))
    .where(eq(run.id, parentRunId));
  if (parent?.status !== "waiting") return false;
  if (parent.wait.kind !== "workflow" || parent.wait.runId !== childRunId) return false;
  const [child] = await db.select().from(run).where(eq(run.id, childRunId));
  if (!child || !isFinished(child.status)) return false;
  if (!(await resumeRun(parentRunId, await outcomeOf(child)))) return false;
  await db.update(run).set({ outcomeEncrypted: null }).where(eq(run.id, childRunId));
  return true;
}

export async function wakeParent(child: Pick<RunRow, "id" | "parentRunId">) {
  if (child.parentRunId) await deliverOutcome(child.parentRunId, child.id);
}

export async function rootOf(row: RunRow) {
  let rootRunId = row.id;
  let parentRunId = row.parentRunId;
  let depth = 0;
  while (parentRunId && depth < 10) {
    const [parent] = await db
      .select({ id: run.id, parentRunId: run.parentRunId })
      .from(run)
      .where(eq(run.id, parentRunId));
    if (!parent) break;
    rootRunId = parent.id;
    parentRunId = parent.parentRunId;
    depth++;
  }
  return { rootRunId, depth };
}
