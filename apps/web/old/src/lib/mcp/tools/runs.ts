import { jsonSchema } from "@repo/engine/graph";
import { isTriggerType } from "@repo/engine/registry";
import { z } from "zod";

import { runStatuses } from "~/lib/db/schema";
import { resolveProject, truncateJson } from "~/lib/mcp/context";
import { defineTool } from "~/lib/mcp/define-tool";
import * as runs from "~/lib/runs/service";
import { getWorkflow } from "~/lib/workflows/service";

import { additive, idempotent, projectRef, readOnly, workflowId } from "./shared";

const runId = z.string().min(1).describe("Run id, as returned by run_workflow or list_runs.");

const maxChars = z
  .number()
  .int()
  .min(200)
  .max(50_000)
  .default(2_000)
  .describe(
    "Longest step input or output to return, in characters. Longer values come back cut, with their size.",
  );

async function runReport(userId: string, id: string, limit: number) {
  const found = await runs.getRun(userId, id);
  const keyOf = new Map(found.graph.nodes.map((node) => [node.id, node.key]));
  return {
    run: found.run,
    workflowName: found.workflowName,
    projectSlug: found.projectSlug,
    version: found.version,
    input: truncateJson(found.input, limit),
    steps: found.steps.map((step) => ({
      node: keyOf.get(step.nodeId) ?? step.nodeId,
      seq: step.seq,
      status: step.status,
      error: step.error,
      durationMs: step.finishedAt - step.startedAt,
      input: truncateJson(step.input, limit),
      output: truncateJson(step.output, limit),
    })),
  };
}

export const runTools = [
  defineTool({
    name: "run_workflow",
    title: "Run a workflow",
    description: [
      "Start a run and, by default, wait for it to finish and return each step result.",
      "mode draft runs the current draft (good for testing changes); mode published runs the published version.",
      "The trigger defaults to the Manual Trigger, or the only trigger. For a Webhook Trigger, input becomes the request body. A Schedule Trigger runs at once, with { scheduledAt, firedAt, cron, timezone } as the trigger unless input is given.",
    ].join(" "),
    scope: "chainos:run",
    input: z.object({
      workflowId,
      mode: z.enum(["draft", "published"]).default("draft"),
      trigger: z.string().optional().describe("Trigger node id or key to start from."),
      input: jsonSchema.optional().describe("Run input. Defaults to the Manual Trigger input."),
      waitSeconds: z
        .number()
        .int()
        .min(0)
        .max(120)
        .default(30)
        .describe("How long to wait for the run to finish. 0 returns at once."),
      maxChars,
    }),
    annotations: additive,
    run: async (context, args) => {
      const found = await getWorkflow(context.userId, args.workflowId);
      const triggers = found.draftGraph.nodes.filter((node) => isTriggerType(node.type));
      const trigger = args.trigger
        ? triggers.find((node) => node.id === args.trigger || node.key === args.trigger)
        : (triggers.find((node) => node.type === "manual_trigger") ??
          (triggers.length === 1 ? triggers[0] : undefined));
      if (!trigger) {
        throw new Error(
          triggers.length === 0
            ? "This workflow has no trigger. Add one with edit_workflow."
            : `Pick a trigger: ${triggers.map((node) => node.key).join(", ")}.`,
        );
      }
      const started = await runs.startRun(
        context.userId,
        {
          workflowId: args.workflowId,
          triggerNodeId: trigger.id,
          mode: args.mode,
          input: args.input,
        },
        "mcp",
      );
      const finished =
        args.waitSeconds > 0
          ? await runs.waitForRun(context.userId, started.runId, args.waitSeconds * 1000)
          : false;
      return {
        finished,
        ...(await runReport(context.userId, started.runId, args.maxChars)),
      };
    },
  }),
  defineTool({
    name: "list_runs",
    title: "List runs",
    description:
      "List runs, newest first. Filter by project, workflow or status, and page with the returned cursor.",
    scope: "chainos:read",
    input: z.object({
      project: projectRef.optional(),
      workflowId: workflowId.optional(),
      status: z.enum(runStatuses).optional(),
      cursor: z.string().optional(),
      limit: z.number().int().min(1).max(100).default(20),
    }),
    annotations: readOnly,
    run: async (context, args) => {
      const projectSlug = args.project
        ? (await resolveProject(context.userId, args.project)).slug
        : undefined;
      return runs.listRuns(
        context.userId,
        {
          projectSlug,
          workflowId: args.workflowId,
          status: args.status,
          cursor: args.cursor,
        },
        args.limit,
      );
    },
  }),
  defineTool({
    name: "get_run",
    title: "Get a run",
    description: "Get a run with its status, error, input and every step result in order.",
    scope: "chainos:read",
    input: z.object({ runId, maxChars }),
    annotations: readOnly,
    run: (context, args) => runReport(context.userId, args.runId, args.maxChars),
  }),
  defineTool({
    name: "wait_for_run",
    title: "Wait for a run",
    description:
      "Wait up to the given seconds for a queued or running run to finish, then return it.",
    scope: "chainos:read",
    input: z.object({
      runId,
      waitSeconds: z.number().int().min(1).max(120).default(30),
      maxChars,
    }),
    annotations: readOnly,
    run: async (context, args) => {
      const finished = await runs.waitForRun(context.userId, args.runId, args.waitSeconds * 1000);
      return { finished, ...(await runReport(context.userId, args.runId, args.maxChars)) };
    },
  }),
  defineTool({
    name: "cancel_run",
    title: "Cancel a run",
    description: "Stop a queued or running run.",
    scope: "chainos:run",
    input: z.object({ runId }),
    annotations: idempotent,
    run: async (context, args) => {
      await runs.stopRun(context.userId, args.runId);
      return { canceled: true, runId: args.runId };
    },
  }),
];
