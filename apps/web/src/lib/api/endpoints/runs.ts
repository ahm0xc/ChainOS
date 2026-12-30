import { jsonSchema } from "@repo/engine/graph";
import { isTriggerType } from "@repo/engine/registry";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { allowedProjectIds, projectFor, runFor, workflowFor } from "~/lib/api/context";
import type { ApiContext } from "~/lib/api/context";
import { defineEndpoint } from "~/lib/api/define-endpoint";
import { apiError } from "~/lib/api/errors";
import { runDetailSchema, runSchema, toTimestamp, waitSecondsSchema } from "~/lib/api/schemas";
import { db } from "~/lib/db";
import { runStatuses, workflowSnapshot } from "~/lib/db/schema";
import * as runs from "~/lib/runs/service";
import { approvalReasonMax } from "~/lib/runs/types";
import type { RunView, StepAttempt } from "~/lib/runs/types";

const runParams = z.object({ runId: z.string().describe("Run id.") });

const runResponse = z.object({ run: runDetailSchema });

const waitSeconds = waitSecondsSchema
  .default(0)
  .describe(
    "Wait up to this many seconds for the run to finish or pause at a Wait node before answering. 0 answers at once.",
  );

function runView(
  run: RunView,
  names: { workflowName: string; projectSlug: string; projectName: string },
) {
  return {
    id: run.id,
    workflowId: run.workflowId,
    workflowName: names.workflowName,
    project: { slug: names.projectSlug, name: names.projectName },
    status: run.status,
    trigger: run.trigger,
    triggerNodeId: run.triggerNodeId,
    error: run.error,
    createdAt: toTimestamp(run.createdAt),
    startedAt: toTimestamp(run.startedAt),
    finishedAt: toTimestamp(run.finishedAt),
    waitUntil: toTimestamp(run.waitUntil),
  };
}

function attemptOf(attempt: StepAttempt) {
  return {
    ...attempt,
    startedAt: toTimestamp(attempt.startedAt),
    finishedAt: toTimestamp(attempt.finishedAt),
  };
}

async function runDetail(context: ApiContext, runId: string, waitFor = 0) {
  if (waitFor > 0) await runs.waitForRun(context.userId, runId, waitFor * 1000);
  const [found, waitingFor] = await Promise.all([
    runs.getRun(context.userId, runId),
    runs.getRunWait(context.userId, runId),
  ]);
  const keyOf = new Map(found.graph.nodes.map((node) => [node.id, node.key]));
  return {
    run: {
      ...runView(found.run, found),
      version: found.version,
      replayOf: found.source?.id ?? null,
      input: found.input,
      waitingFor: waitingFor
        ? {
            ...waitingFor,
            until: toTimestamp(waitingFor.until),
            approval: waitingFor.approval
              ? {
                  ...waitingFor.approval,
                  requestedAt: toTimestamp(waitingFor.approval.requestedAt),
                }
              : null,
            retry: waitingFor.retry
              ? {
                  maxTries: waitingFor.retry.maxTries,
                  attempts: waitingFor.retry.attempts.map(attemptOf),
                }
              : null,
          }
        : null,
      steps: found.steps.map((step) => ({
        id: step.id,
        nodeId: step.nodeId,
        node: keyOf.get(step.nodeId) ?? step.nodeId,
        seq: step.seq,
        status: step.status,
        error: step.error,
        startedAt: toTimestamp(step.startedAt),
        finishedAt: toTimestamp(step.finishedAt),
        input: step.input,
        output: step.output,
        approval: step.approval
          ? {
              ...step.approval,
              requestedAt: toTimestamp(step.approval.requestedAt),
              decidedAt: toTimestamp(step.approval.decidedAt),
            }
          : null,
        attempts: step.attempts?.map(attemptOf) ?? null,
      })),
    },
  };
}

async function publishedGraphOf(snapshotId: string | null) {
  const [snapshot] = snapshotId
    ? await db
        .select({ graph: workflowSnapshot.graph })
        .from(workflowSnapshot)
        .where(eq(workflowSnapshot.id, snapshotId))
    : [];
  if (!snapshot) {
    throw apiError(422, "unprocessable", "Publish the workflow before running it.");
  }
  return snapshot.graph;
}

export const runEndpoints = [
  defineEndpoint({
    method: "POST",
    path: "/workflows/{workflowId}/runs",
    operationId: "runWorkflow",
    tag: "Runs",
    summary: "Run a workflow",
    description:
      "Start a run. The answer comes at once with the run queued, unless waitSeconds is set. mode published runs the published version, whether the workflow is on or off; mode draft runs the current draft. The trigger defaults to the Manual Trigger, or to the only trigger. For a Webhook Trigger, input becomes the request body. The run counts toward usage like any other.",
    scope: "chainos:run",
    params: z.object({ workflowId: z.string().describe("Workflow id.") }),
    body: z.object({
      mode: z.enum(["published", "draft"]).default("published"),
      trigger: z.string().optional().describe("Id or key of the trigger node to start from."),
      input: jsonSchema.optional().describe("The data the trigger hands to the workflow."),
      waitSeconds,
    }),
    status: 201,
    response: runResponse,
    run: async (context, { params, body }) => {
      const found = await workflowFor(context, params.workflowId);
      const graph =
        body.mode === "draft"
          ? found.workflow.draftGraph
          : await publishedGraphOf(found.workflow.publishedSnapshotId);
      const triggers = graph.nodes.filter((node) => isTriggerType(node.type));
      const trigger = body.trigger
        ? triggers.find((node) => node.id === body.trigger || node.key === body.trigger)
        : (triggers.find((node) => node.type === "manual_trigger") ??
          (triggers.length === 1 ? triggers[0] : undefined));
      if (!trigger) {
        throw apiError(
          422,
          "unprocessable",
          triggers.length === 0
            ? "This workflow has no trigger."
            : `Pick a trigger: ${triggers.map((node) => node.key).join(", ")}.`,
        );
      }
      const started = await runs.startRun(
        context.userId,
        {
          workflowId: params.workflowId,
          triggerNodeId: trigger.id,
          mode: body.mode,
          input: body.input,
        },
        "api",
      );
      return runDetail(context, started.runId, body.waitSeconds);
    },
  }),
  defineEndpoint({
    method: "GET",
    path: "/runs",
    operationId: "listRuns",
    tag: "Runs",
    summary: "List runs",
    description:
      "Runs this key can see, newest first, without their steps. Pass nextCursor back as cursor for the next page; it is null on the last page.",
    scope: "chainos:read",
    query: z.object({
      project: z.string().optional().describe("Only this project. A project id or slug."),
      workflowId: z.string().optional().describe("Only this workflow."),
      status: z.enum(runStatuses).optional(),
      cursor: z.string().optional().describe("nextCursor from the page before."),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    }),
    response: z.object({ runs: z.array(runSchema), nextCursor: z.string().nullable() }),
    run: async (context, { query }) => {
      const projectSlug = query.project
        ? (await projectFor(context, query.project)).slug
        : undefined;
      if (query.workflowId) await workflowFor(context, query.workflowId);
      const page = await runs.listRuns(
        context.userId,
        { projectSlug, workflowId: query.workflowId, status: query.status, cursor: query.cursor },
        query.limit,
        allowedProjectIds(context),
      );
      return {
        runs: page.runs.map((run) => runView(run, run)),
        nextCursor: page.nextCursor,
      };
    },
  }),
  defineEndpoint({
    method: "GET",
    path: "/runs/{runId}",
    operationId: "getRun",
    tag: "Runs",
    summary: "Get a run",
    description:
      "A run with its status, error, input and every step in order. Set waitSeconds to hold the request open until the run finishes or pauses, instead of asking again and again.",
    scope: "chainos:read",
    params: runParams,
    query: z.object({ waitSeconds }),
    response: runResponse,
    run: async (context, { params, query }) => {
      await runFor(context, params.runId);
      return runDetail(context, params.runId, query.waitSeconds);
    },
  }),
  defineEndpoint({
    method: "POST",
    path: "/runs/{runId}/cancel",
    operationId: "cancelRun",
    tag: "Runs",
    summary: "Cancel a run",
    description: "Stop a queued, running or waiting run. A finished run is left as it is.",
    scope: "chainos:run",
    params: runParams,
    response: runResponse,
    run: async (context, { params }) => {
      await runFor(context, params.runId);
      await runs.stopRun(context.userId, params.runId);
      return runDetail(context, params.runId);
    },
  }),
  defineEndpoint({
    method: "POST",
    path: "/runs/{runId}/replay",
    operationId: "replayRun",
    tag: "Runs",
    summary: "Replay a run",
    description:
      "Start a new run with the exact trigger data of a past run, from the same trigger. version same reruns the workflow as it was in that run; draft runs the current draft, to check a fix. It counts as a run.",
    scope: "chainos:run",
    params: runParams,
    body: z.object({
      version: z.enum(["same", "draft"]).default("same"),
      waitSeconds,
    }),
    status: 201,
    response: runResponse,
    run: async (context, { params, body }) => {
      await runFor(context, params.runId);
      const started = await runs.replayRun(
        context.userId,
        { runId: params.runId, mode: body.version },
        "api",
      );
      return runDetail(context, started.runId, body.waitSeconds);
    },
  }),
  defineEndpoint({
    method: "POST",
    path: "/runs/{runId}/resume",
    operationId: "resumeRun",
    tag: "Runs",
    summary: "Resume a waiting run",
    description:
      "Resume a run that is paused at a Wait node now, without waiting for its time, webhook call or form. For a run whose waitingFor.kind is approval, send decision and approvalId to approve or reject the tool call an AI Agent asked for.",
    scope: "chainos:run",
    params: runParams,
    body: z.object({
      waitSeconds,
      decision: z
        .enum(["approve", "reject"])
        .optional()
        .describe(
          "Needed when the run waits for an approval. approve runs the tool call; reject skips it and tells the agent.",
        ),
      reason: z
        .string()
        .max(approvalReasonMax)
        .optional()
        .describe("Why, for the agent to read when the call is rejected, and for the run history."),
      approvalId: z
        .string()
        .optional()
        .describe(
          "waitingFor.approval.id of the request being answered. Needed with decision, so a repeated or late call cannot decide a later request.",
        ),
    }),
    response: runResponse,
    run: async (context, { params, body }) => {
      await runFor(context, params.runId);
      if (body.decision && !body.approvalId) {
        throw apiError(
          422,
          "unprocessable",
          "Send approvalId with a decision. It is waitingFor.approval.id of the request you are answering.",
        );
      }
      if (body.decision && body.approvalId) {
        await runs.decideApproval(
          context.userId,
          params.runId,
          { decision: body.decision, reason: body.reason, approvalId: body.approvalId },
          "api",
        );
      } else {
        await runs.resumeRunNow(context.userId, params.runId);
      }
      return runDetail(context, params.runId, body.waitSeconds);
    },
  }),
];
