import type { JsonValue } from "@repo/engine/graph";
import { isTriggerType, nodeOf, sampleOutputOf } from "@repo/engine/registry";
import { schedulePayloadOf, scheduleOf } from "@repo/engine/schedule";
import { notFound } from "@tanstack/react-router";
import { and, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";

import { ownedProjectBySlug, ownedWorkflow } from "~/lib/access";
import { db } from "~/lib/db";
import { user } from "~/lib/db/auth-schema";
import {
  project,
  run,
  runStep,
  workflow,
  workflowSnapshot,
  workflowTrigger,
} from "~/lib/db/schema";
import type { RunStatus, RunTrigger } from "~/lib/db/schema";
import { samplesOf } from "~/lib/expressions/samples";
import { runningNodeIdsOf, subscribeToRun } from "~/lib/runner/events";
import { withoutFileData } from "~/lib/runner/file-data";
import { cancelRun, enqueueRun, waitForTestWebhook } from "~/lib/runner/queue";
import { upsertSnapshot } from "~/lib/runner/snapshots";
import { flushSteps } from "~/lib/runner/step-recorder";
import { resumeRun, runInfoOf, waitOf } from "~/lib/runner/waits";

import type { ListRunsInput, ReplayRunInput, StartRunInput } from "./schemas";
import { isFinished } from "./types";
import { runViewColumns, toAttemptView, toRunView, toStepView } from "./views";

const pageSize = 50;
const sampleRuns = 5;
const sampleSteps = 2000;

function isSettled(status: RunStatus) {
  return isFinished(status) || status === "waiting";
}

function matching(
  table: { id: AnyColumn; workflowId: AnyColumn; status: AnyColumn },
  input: ListRunsInput,
) {
  return and(
    input.workflowId ? eq(table.workflowId, input.workflowId) : undefined,
    input.status ? eq(table.status, input.status) : undefined,
    input.cursor ? lt(table.id, input.cursor) : undefined,
  );
}

// No project can add more than a page to the result, so only that many of its newest runs are read and sorted.
function newestOfEachProject(input: ListRunsInput, amount: number) {
  const newest = alias(run, "newest");
  const parent = alias(workflow, "newest_workflow");
  return db
    .select({ id: newest.id })
    .from(newest)
    .innerJoin(parent, eq(parent.id, newest.workflowId))
    .where(and(eq(newest.projectId, project.id), isNull(parent.deletedAt), matching(newest, input)))
    .orderBy(desc(newest.id))
    .limit(amount);
}

export function newestRuns(
  userId: string,
  input: ListRunsInput,
  projectId: string | null,
  amount: number,
  onlyProjectIds?: readonly string[],
) {
  const isNarrow = Boolean(projectId || input.workflowId);
  return db
    .select({
      run: runViewColumns,
      workflowName: workflow.name,
      projectSlug: project.slug,
      projectName: project.name,
    })
    .from(run)
    .innerJoin(workflow, eq(workflow.id, run.workflowId))
    .innerJoin(project, eq(project.id, run.projectId))
    .where(
      and(
        eq(project.ownerId, userId),
        isNull(project.deletedAt),
        isNull(workflow.deletedAt),
        projectId ? eq(run.projectId, projectId) : undefined,
        onlyProjectIds ? inArray(run.projectId, [...onlyProjectIds]) : undefined,
        isNarrow ? undefined : inArray(run.id, newestOfEachProject(input, amount)),
        matching(run, input),
      ),
    )
    .orderBy(desc(run.id))
    .limit(amount);
}

export async function listRuns(
  userId: string,
  input: ListRunsInput,
  limit = pageSize,
  onlyProjectIds?: readonly string[],
) {
  const scope = input.projectSlug ? await ownedProjectBySlug(userId, input.projectSlug) : null;
  const rows = await newestRuns(userId, input, scope?.id ?? null, limit + 1, onlyProjectIds);
  const page = rows.slice(0, limit);
  return {
    runs: page.map((row) => ({
      ...toRunView(row.run),
      workflowName: row.workflowName,
      projectSlug: row.projectSlug,
      projectName: row.projectName,
    })),
    nextCursor: rows.length > limit ? (page.at(-1)?.run.id ?? null) : null,
  };
}

export async function getRun(userId: string, runId: string) {
  const [found] = await db
    .select({
      run,
      graph: workflowSnapshot.graph,
      version: workflowSnapshot.version,
      workflowName: workflow.name,
      projectSlug: project.slug,
      projectName: project.name,
    })
    .from(run)
    .innerJoin(workflow, eq(workflow.id, run.workflowId))
    .innerJoin(project, eq(project.id, run.projectId))
    .innerJoin(workflowSnapshot, eq(workflowSnapshot.id, run.snapshotId))
    .where(and(eq(run.id, runId), eq(project.ownerId, userId)));
  if (!found) throw notFound();
  await flushSteps(found.run.id);
  const [steps, [source]] = await Promise.all([
    db.select().from(runStep).where(eq(runStep.runId, found.run.id)).orderBy(runStep.seq),
    found.run.sourceRunId
      ? db
          .select({ id: run.id, workflowId: run.workflowId, workflowName: workflow.name })
          .from(run)
          .innerJoin(workflow, eq(workflow.id, run.workflowId))
          .where(eq(run.id, found.run.sourceRunId))
      : [],
  ]);
  return {
    source: source ?? null,
    run: toRunView(found.run),
    input: withoutFileData(found.run.input ?? null),
    graph: found.graph,
    version: found.version,
    workflowName: found.workflowName,
    projectSlug: found.projectSlug,
    projectName: found.projectName,
    steps: steps.map(toStepView),
    runningNodeIds: runningNodeIdsOf(found.run.id),
  };
}

export async function getNodeSamples(userId: string, workflowId: string) {
  const found = await ownedWorkflow(userId, workflowId);
  const runs = await db
    .select({ id: run.id })
    .from(run)
    .where(eq(run.workflowId, found.workflow.id))
    .orderBy(desc(run.id))
    .limit(sampleRuns);
  if (runs.length === 0) return {};
  const steps = await db
    .select({
      runId: runStep.runId,
      nodeId: runStep.nodeId,
      status: runStep.status,
      input: runStep.input,
      output: runStep.output,
    })
    .from(runStep)
    .where(
      inArray(
        runStep.runId,
        runs.map((item) => item.id),
      ),
    )
    .orderBy(desc(runStep.runId), runStep.seq)
    .limit(sampleSteps);
  const newestRun = new Map<string, string>();
  for (const step of steps) {
    if (step.status === "success" && !newestRun.has(step.nodeId)) {
      newestRun.set(step.nodeId, step.runId);
    }
  }
  return samplesOf(
    steps
      .filter((step) => newestRun.get(step.nodeId) === step.runId)
      .map((step) => ({
        nodeId: step.nodeId,
        status: step.status,
        input: step.input ?? null,
        output: step.output ?? null,
      })),
  );
}

function parseManualInput(raw: JsonValue | undefined): JsonValue {
  if (typeof raw !== "string") return {};
  const text = raw.trim();
  if (!text) return {};
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    throw new Error("The Manual Trigger input is not valid JSON.");
  }
}

export async function startRun(
  userId: string,
  input: StartRunInput,
  trigger: Extract<RunTrigger, "manual" | "mcp" | "api"> = "manual",
) {
  const found = await ownedWorkflow(userId, input.workflowId);

  let snapshotId = found.workflow.publishedSnapshotId;
  let graph = found.workflow.draftGraph;
  if (input.mode === "draft") {
    snapshotId = (await upsertSnapshot(found.workflow.id, graph)).id;
  } else {
    if (!snapshotId) throw new Error("Publish the workflow before running it.");
    const [snapshot] = await db
      .select({ graph: workflowSnapshot.graph })
      .from(workflowSnapshot)
      .where(eq(workflowSnapshot.id, snapshotId));
    if (!snapshot) throw new Error("The published copy is missing. Publish again.");
    graph = snapshot.graph;
  }

  const node = graph.nodes.find((item) => item.id === input.triggerNodeId);
  if (!node || !isTriggerType(node.type)) {
    throw new Error("Pick a trigger to start the run from.");
  }

  const now = new Date();
  const payload: JsonValue =
    node.type === "manual_trigger"
      ? (input.input ?? parseManualInput(node.config.input))
      : node.type === "schedule_trigger"
        ? (input.input ?? schedulePayloadOf(scheduleOf(node.config), now, now))
        : node.type === "webhook_trigger"
          ? { method: "POST", headers: {}, query: {}, body: input.input ?? {} }
          : nodeOf(node.type)?.trigger?.kind === "poll" ||
              nodeOf(node.type)?.trigger?.kind === "error"
            ? (input.input ?? sampleOutputOf(node.type, node.config))
            : (input.input ?? {});

  const runId = await enqueueRun({
    workflowId: found.workflow.id,
    projectId: found.project.id,
    snapshotId,
    trigger,
    triggerNodeId: node.id,
    input: payload,
  });
  return { runId };
}

export async function replayRun(
  userId: string,
  input: ReplayRunInput,
  trigger: Extract<RunTrigger, "manual" | "mcp" | "api"> = "manual",
) {
  const [original] = await db
    .select({
      workflowId: run.workflowId,
      snapshotId: run.snapshotId,
      triggerNodeId: run.triggerNodeId,
      input: run.input,
    })
    .from(run)
    .innerJoin(project, eq(project.id, run.projectId))
    .where(and(eq(run.id, input.runId), eq(project.ownerId, userId)));
  if (!original) throw notFound();
  const found = await ownedWorkflow(userId, original.workflowId);

  let snapshotId = original.snapshotId;
  if (input.mode === "draft") {
    const graph = found.workflow.draftGraph;
    const node = graph.nodes.find((item) => item.id === original.triggerNodeId);
    if (!node || !isTriggerType(node.type)) {
      throw new Error("The trigger this run started from is no longer in the draft.");
    }
    snapshotId = (await upsertSnapshot(found.workflow.id, graph)).id;
  }

  const runId = await enqueueRun({
    workflowId: found.workflow.id,
    projectId: found.project.id,
    snapshotId,
    trigger,
    triggerNodeId: original.triggerNodeId,
    input: original.input ?? null,
    sourceRunId: input.runId,
  });
  return { runId };
}

async function ownedRunId(userId: string, runId: string) {
  const [found] = await db
    .select({ id: run.id, status: run.status })
    .from(run)
    .innerJoin(project, eq(project.id, run.projectId))
    .where(and(eq(run.id, runId), eq(project.ownerId, userId)));
  if (!found) throw notFound();
  return found;
}

export async function stopRun(userId: string, runId: string) {
  const found = await ownedRunId(userId, runId);
  await cancelRun(found.id);
}

export async function getRunWait(userId: string, runId: string) {
  const found = await ownedRunId(userId, runId);
  const waiting = await waitOf(found.id);
  if (!waiting) return null;
  const { wait, nodeId } = waiting;
  const links = runInfoOf(found.id, waiting.turn);
  return {
    kind: wait.kind,
    nodeId,
    until: wait.until,
    method: wait.kind === "webhook" ? wait.method : null,
    resumeUrl: wait.kind === "webhook" ? links.resumeUrl : null,
    resumeFormUrl: wait.kind === "form" ? links.resumeFormUrl : null,
    childRunId: wait.kind === "workflow" ? wait.runId : null,
    approval: wait.kind === "approval" ? wait.approval : null,
    retry:
      wait.kind === "retry"
        ? { maxTries: wait.maxTries, attempts: wait.attempts.map(toAttemptView) }
        : null,
  };
}

export type ApprovalDecision = {
  decision: "approve" | "reject";
  reason?: string;
  approvalId: string;
};

export async function decideApproval(
  userId: string,
  runId: string,
  input: ApprovalDecision,
  via: "app" | "mcp" | "api" = "app",
) {
  const found = await ownedRunId(userId, runId);
  const waiting = await waitOf(found.id);
  if (waiting?.wait.kind !== "approval") {
    throw new Error("This run is not waiting for an approval.");
  }
  const { approval } = waiting.wait;
  const stale = "This approval was already answered. Read the run again to see what it waits for.";
  if (input.approvalId !== approval.id) throw new Error(stale);
  const [decider] = await db
    .select({ name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId));
  const data = {
    approvalId: approval.id,
    decision: input.decision,
    reason: input.reason?.trim() || null,
    decidedBy: decider?.name.trim() || decider?.email || null,
    via,
    decidedAt: Date.now(),
  };
  if (!(await resumeRun(found.id, { resumedBy: "approval", data }, undefined, approval.id))) {
    throw new Error(stale);
  }
  return { tool: approval.tool, decision: input.decision };
}

export async function resumeRunNow(userId: string, runId: string) {
  const found = await ownedRunId(userId, runId);
  const waiting = await waitOf(found.id);
  if (!waiting) throw new Error("This run is not waiting.");
  if (waiting.wait.kind === "workflow") {
    throw new Error("This run is waiting for a workflow it called. Resume that run instead.");
  }
  if (waiting.wait.kind === "approval") {
    throw new Error(
      `This run is waiting for a person to approve or reject the tool call ${waiting.wait.approval.tool}. Approve or reject it instead.`,
    );
  }
  if (!(await resumeRun(found.id, { resumedBy: "manual" }))) {
    throw new Error("This run is not waiting.");
  }
}

export async function waitForRun(userId: string, runId: string, timeoutMs: number) {
  const found = await ownedRunId(userId, runId);
  if (isSettled(found.status)) return true;
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => finish(false), timeoutMs);
    const unsubscribe = subscribeToRun(runId, (event) => {
      if (event.type === "finished") finish(true);
      if (event.type === "status" && event.run.status === "waiting") finish(true);
    });
    function finish(done: boolean) {
      clearTimeout(timer);
      unsubscribe();
      resolve(done);
    }
    void ownedRunId(userId, runId).then((latest) => {
      if (isSettled(latest.status)) finish(true);
    });
  });
}

export async function listenForTestWebhook(
  userId: string,
  workflowId: string,
  nodeId: string,
  timeoutMs = 120_000,
) {
  const found = await ownedWorkflow(userId, workflowId);
  const [trigger] = await db
    .select({ token: workflowTrigger.token })
    .from(workflowTrigger)
    .where(
      and(eq(workflowTrigger.workflowId, found.workflow.id), eq(workflowTrigger.nodeId, nodeId)),
    );
  if (!trigger) throw new Error("Save the workflow before listening for a test request.");
  return { runId: await waitForTestWebhook(trigger.token, timeoutMs) };
}
