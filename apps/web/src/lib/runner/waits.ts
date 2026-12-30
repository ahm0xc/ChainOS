import type {
  JsonValue,
  PendingWait,
  ResumeInput,
  RunInfo,
  RunJournal,
  WaitRequest,
} from "@repo/engine";
import { and, asc, count, eq, lte, min, sql } from "drizzle-orm";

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

export type ResumeLinks = { turn: number; reached: Record<string, number> };

type StoredWait = WaitRequest & { turn?: number };

const firstLinks: ResumeLinks = { turn: 0, reached: {} };

// A link is sent before the run reaches the Wait it is for, so it is tied to the number of webhook
// and form waits that came before. The first keeps the plain run id, as links already sent do.
export function resumeTokenOf(runId: string, turn = 0) {
  return signValue(turn === 0 ? runId : `${runId}~${turn}`);
}

export function resumeClaimOf(token: string) {
  const value = readSignedValue(token);
  if (!value) return null;
  const [runId = "", turn = "0"] = value.split("~");
  return { runId, turn: Number(turn) };
}

export function runInfoOf(runId: string, turn = 0): RunInfo {
  const token = resumeTokenOf(runId, turn);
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
  links: ResumeLinks = firstLinks,
): Promise<{ saved: RunRow } | { error: string }> {
  // A node that paused alongside another one is reached now and waited for later, with today's link.
  const reached = { ...links.reached };
  for (const key of Object.keys(journal.parked)) reached[key] ??= links.turn;
  const turn = reached[wait.key] ?? links.turn;
  delete reached[wait.key];
  const state = JSON.stringify({ journal, wait, links: { turn: links.turn, reached } });
  if (state.length > maxCheckpointBytes) {
    return {
      error:
        "The run holds more than 5 MB of step results, which is too much to pause. Keep less data in the steps before the node that paused.",
    };
  }
  const values = {
    nodeId: wait.nodeId,
    wait: { ...wait.request, turn },
    stateEncrypted: encryptSecret(state),
    payload: null,
  };
  let isFull = false;
  const saveCheckpoint = async (tx: Parameters<Parameters<typeof db.transaction>[0]>[0]) => {
    const [waiting] = await tx
      .select({ total: count() })
      .from(run)
      .where(and(eq(run.workflowId, row.workflowId), eq(run.status, "waiting")));
    if ((waiting?.total ?? 0) >= env.MAX_WAITING_RUNS_PER_WORKFLOW) {
      isFull = true;
      return undefined;
    }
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
  };
  // Counting inside a write transaction stops two runs from both taking the last place.
  const saved = await db.transaction(saveCheckpoint, { behavior: "immediate" });
  if (isFull) {
    return {
      error: `This workflow already has ${env.MAX_WAITING_RUNS_PER_WORKFLOW} waiting runs, which is the most allowed.`,
    };
  }
  if (!saved) return { error: "The run could not be paused." };
  publishRunEvent(row.id, { type: "status", run: toRunView(saved) });
  finishHeldRequest(row.id, "waiting");
  return { saved };
}

export async function loadResume(
  runId: string,
): Promise<(ResumeInput & { links: ResumeLinks }) | null> {
  const [checkpoint] = await db
    .select({ stateEncrypted: runCheckpoint.stateEncrypted, payload: runCheckpoint.payload })
    .from(runCheckpoint)
    .where(eq(runCheckpoint.runId, runId));
  if (!checkpoint) return null;
  const state = JSON.parse(decryptSecret(checkpoint.stateEncrypted)) as {
    journal: RunJournal;
    wait: PendingWait;
    links?: ResumeLinks;
  };
  const links = state.links ?? firstLinks;
  const usedLink = state.wait.request.kind === "webhook" || state.wait.request.kind === "form";
  return {
    ...state,
    links: { ...links, turn: links.turn + (usedLink ? 1 : 0) },
    payload: checkpoint.payload ?? null,
  };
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
  if (found?.status !== "waiting") return null;
  return { ...found, turn: (found.wait as StoredWait).turn ?? 0 };
}

export async function resumeRun(
  runId: string,
  payload: JsonValue,
  turn?: number,
  approvalId?: string,
) {
  // Checked as the run is claimed, because it can reach its next wait while a request is being read.
  const isSameTurn =
    turn === undefined
      ? undefined
      : sql`exists (select 1 from ${runCheckpoint} where ${runCheckpoint.runId} = ${runId} and coalesce(json_extract(${runCheckpoint.wait}, '$.turn'), 0) = ${turn})`;
  const isSameApproval =
    approvalId === undefined
      ? undefined
      : sql`exists (select 1 from ${runCheckpoint} where ${runCheckpoint.runId} = ${runId} and json_extract(${runCheckpoint.wait}, '$.approval.id') = ${approvalId})`;
  const resumed = await db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(run)
      .set({ status: "queued", waitUntil: null })
      .where(and(eq(run.id, runId), eq(run.status, "waiting"), isSameTurn, isSameApproval))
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
    const resumedBy = row.wait.kind === "time" || row.wait.kind === "retry" ? "time" : "timeout";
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
