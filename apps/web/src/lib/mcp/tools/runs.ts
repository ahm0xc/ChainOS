import { jsonSchema } from "@repo/engine/graph";
import { isTriggerType } from "@repo/engine/registry";
import { z } from "zod";

import { ownedWorkflow } from "~/lib/access";
import { runStatuses } from "~/lib/db/schema";
import { resolveProject, truncateJson } from "~/lib/mcp/context";
import { defineTool } from "~/lib/mcp/define-tool";
import { assertCanChangeTestConfig, nodeTestSourceOf } from "~/lib/mcp/node-test-args";
import * as nodeTest from "~/lib/runs/node-test";
import type { NodeTestScopeResult } from "~/lib/runs/node-test-scope";
import * as runs from "~/lib/runs/service";
import { approvalReasonMax } from "~/lib/runs/types";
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

const nodeRef = z.string().min(1).describe("Node id or key in the workflow draft.");

const testFrom = z
  .enum(["mock", "run"])
  .optional()
  .describe(
    "mock uses example values for the trigger and earlier nodes. run uses what they really produced in a past run. Defaults to run when runId is given, else mock.",
  );

const testRunId = z
  .string()
  .min(1)
  .optional()
  .describe(
    "The past run to take values from. Giving it means from run; it cannot be combined with from mock. With from run and no runId, the newest finished run is used.",
  );

async function draftNodeOf(userId: string, workflowId: string, ref: string) {
  const found = await ownedWorkflow(userId, workflowId);
  const node = found.workflow.draftGraph.nodes.find((item) => item.id === ref || item.key === ref);
  if (!node)
    throw new Error(
      `The node ${ref} is not in the workflow draft. Use get_workflow to see the nodes.`,
    );
  return node;
}

function truncatedScope(scope: NodeTestScopeResult["scope"], limit: number) {
  return {
    trigger: truncateJson(scope.trigger, limit),
    nodes: Object.fromEntries(
      Object.entries(scope.nodes).map(([key, value]) => [key, truncateJson(value, limit)]),
    ),
    loop: scope.loop
      ? {
          item: truncateJson(scope.loop.item, limit),
          index: scope.loop.index,
          ...(scope.loop.items ? { items: truncateJson(scope.loop.items, limit) } : {}),
        }
      : null,
  };
}

async function runReport(userId: string, id: string, limit: number) {
  const found = await runs.getRun(userId, id);
  const keyOf = new Map(found.graph.nodes.map((node) => [node.id, node.key]));
  return {
    run: found.run,
    waitingFor: await runs.getRunWait(userId, id),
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
      ...(step.approval ? { approval: step.approval } : {}),
      ...(step.attempts ? { attempts: step.attempts } : {}),
    })),
  };
}

export const runTools = [
  defineTool({
    name: "run_workflow",
    title: "Run a workflow",
    description: [
      "Start a run and, by default, wait for it to finish and return each step result.",
      "A run that reaches a long Wait node, or an AI Agent tool that needs approval, comes back with status waiting and waitingFor, which says what resumes it.",
      "mode draft runs the current draft (good for testing changes); mode published runs the published version.",
      "The trigger defaults to the Manual Trigger, or the only trigger. For a Webhook Trigger, input becomes the request body. A Schedule Trigger runs at once, with { scheduledAt, firedAt, cron, timezone } as the trigger unless input is given. A poll trigger runs at once with its sample item as the trigger unless input is given; pass one item shaped like the node's output.",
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
    name: "listen_for_test_request",
    title: "Listen for a test request",
    description: [
      "Wait for one request to a Webhook Trigger's testUrl, or one submission of a Form Trigger's test form, and run the current draft once with it. get_workflow lists both addresses under webhooks and forms.",
      "The call returns when the request arrives or the wait ends, so the request has to be sent by the user or another program while this call is open; ask the user to send it, then call this. Only one listener can be open per trigger, and a new one replaces the old.",
      "The testUrl makes every check the production URL makes, with the draft's settings: a request that fails the trigger's authentication, IP allowlist or file limits is refused with 401, 403 or 413, starts no run, and leaves this call waiting.",
      "received false means nothing arrived in time. It runs for real and counts as a run.",
    ].join(" "),
    scope: "chainos:run",
    input: z.object({
      workflowId,
      node: nodeRef.describe("Id or key of the Webhook Trigger or Form Trigger to listen on."),
      listenSeconds: z
        .number()
        .int()
        .min(5)
        .max(120)
        .default(60)
        .describe("How long to wait for the test request."),
      waitSeconds: z
        .number()
        .int()
        .min(0)
        .max(120)
        .default(30)
        .describe("How long to wait for the run to finish once the request arrives."),
      maxChars,
    }),
    annotations: additive,
    run: async (context, args) => {
      const node = await draftNodeOf(context.userId, args.workflowId, args.node);
      const heard = await runs.listenForTestWebhook(
        context.userId,
        args.workflowId,
        node.id,
        args.listenSeconds * 1000,
      );
      if (!heard.runId) return { received: false, node: node.key };
      const finished =
        args.waitSeconds > 0
          ? await runs.waitForRun(context.userId, heard.runId, args.waitSeconds * 1000)
          : false;
      return {
        received: true,
        node: node.key,
        finished,
        ...(await runReport(context.userId, heard.runId, args.maxChars)),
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
      "Wait up to the given seconds for a queued or running run to finish or to pause at a Wait node, then return it.",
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
    name: "replay_run",
    title: "Replay a run",
    description:
      "Start a new run with the exact trigger data of a past run, from the same trigger. Use it to retry a failed webhook, form, schedule, poll or plugin event without waiting for the event to happen again. version same reruns the workflow as it was in that run; draft runs the current draft, to check a fix. It runs for real and counts as a run.",
    scope: "chainos:run",
    input: z.object({
      runId,
      version: z
        .enum(["same", "draft"])
        .default("draft")
        .describe("same is the workflow copy the past run used. draft is the current draft."),
      waitSeconds: z
        .number()
        .int()
        .min(0)
        .max(120)
        .default(30)
        .describe("How long to wait for the new run to finish. 0 returns at once."),
      maxChars,
    }),
    annotations: additive,
    run: async (context, args) => {
      const started = await runs.replayRun(
        context.userId,
        { runId: args.runId, mode: args.version },
        "mcp",
      );
      const finished =
        args.waitSeconds > 0
          ? await runs.waitForRun(context.userId, started.runId, args.waitSeconds * 1000)
          : false;
      return {
        replayOf: args.runId,
        finished,
        ...(await runReport(context.userId, started.runId, args.maxChars)),
      };
    },
  }),
  defineTool({
    name: "resume_run",
    title: "Resume a waiting run",
    description: [
      "Resume a run that is paused at a Wait node now, without waiting for its time, webhook call or form. The Wait node reports resumedBy manual.",
      "A run whose waitingFor.kind is approval is paused because an AI Agent wants to call a tool that needs a person's approval; waitingFor.approval shows the tool and the arguments. Pass decision approve to run that call, or reject to skip it and tell the agent, with an optional reason, together with approvalId set to waitingFor.approval.id. Decide only as the user asked: approving runs the tool for real.",
    ].join(" "),
    scope: "chainos:run",
    input: z.object({
      runId,
      decision: z
        .enum(["approve", "reject"])
        .optional()
        .describe("Needed when the run waits for an approval. Leave out for a Wait node."),
      reason: z
        .string()
        .max(approvalReasonMax)
        .optional()
        .describe(
          "Why. The agent reads it when the call is rejected, and the run history keeps it.",
        ),
      approvalId: z
        .string()
        .optional()
        .describe(
          "waitingFor.approval.id of the request being answered. Needed with decision, so a repeated or late call cannot decide a later request.",
        ),
    }),
    annotations: idempotent,
    run: async (context, args) => {
      if (!args.decision) {
        await runs.resumeRunNow(context.userId, args.runId);
        return { resumed: true, runId: args.runId };
      }
      if (!args.approvalId) {
        throw new Error(
          "Pass approvalId with a decision. It is waitingFor.approval.id of the request you are answering, from get_run.",
        );
      }
      const decided = await runs.decideApproval(
        context.userId,
        args.runId,
        { decision: args.decision, reason: args.reason, approvalId: args.approvalId },
        "mcp",
      );
      return { resumed: true, runId: args.runId, ...decided };
    },
  }),
  defineTool({
    name: "cancel_run",
    title: "Cancel a run",
    description: "Stop a queued, running or waiting run.",
    scope: "chainos:run",
    input: z.object({ runId }),
    annotations: idempotent,
    run: async (context, args) => {
      await runs.stopRun(context.userId, args.runId);
      return { canceled: true, runId: args.runId };
    },
  }),
  defineTool({
    name: "get_node_test_input",
    title: "Get a node's test input",
    description: [
      "Build the data one node would read when it runs: trigger, nodes.<key> (the outputs of earlier nodes) and loop ({ item, index } inside a Loop each branch, else null).",
      "from mock gives example values. from run takes what the trigger and earlier nodes produced in a past run (runId, or the newest finished run), which is the way to reproduce a failure. Passing runId alone means from run.",
      "Warnings say which values are examples, cut or hidden. Edit the result and pass parts of it to test_node as trigger, nodes or loop.",
    ].join(" "),
    scope: "chainos:read",
    input: z.object({ workflowId, node: nodeRef, from: testFrom, runId: testRunId, maxChars }),
    annotations: readOnly,
    run: async (context, args) => {
      const from = nodeTestSourceOf(args);
      const node = await draftNodeOf(context.userId, args.workflowId, args.node);
      const built = await nodeTest.getNodeTestScope(context.userId, {
        workflowId: args.workflowId,
        nodeId: node.id,
        from,
        runId: args.runId,
      });
      return {
        node: node.key,
        scope: truncatedScope(built.scope, args.maxChars),
        warnings: built.warnings,
      };
    },
  }),
  defineTool({
    name: "test_node",
    title: "Test one node",
    description: [
      "Run only this node of the workflow draft and return its input, output and the outputs it continued on.",
      "It runs for real: HTTP calls, messages and storage writes really happen. It does not create a run and is free; it does not count toward usage.",
      "The node reads the same data as get_node_test_input builds (from mock, or from a past run when from is run or runId is given). trigger and loop replace those values, nodes replaces the outputs of the nodes it names, and config changes settings for this test only, key by key, without saving them; config needs the chainos:write scope.",
      "Use it to check a node before running the whole workflow, and with from run to reproduce and fix a failure.",
    ].join(" "),
    scope: "chainos:run",
    input: z.object({
      workflowId,
      node: nodeRef,
      from: testFrom,
      runId: testRunId,
      trigger: jsonSchema.optional().describe("Replaces the trigger value."),
      nodes: z
        .record(z.string(), jsonSchema)
        .optional()
        .describe("Outputs of earlier nodes by node key, each replacing the built value."),
      loop: z
        .object({
          item: jsonSchema,
          index: z.number().int().min(0),
          items: z.array(jsonSchema).optional(),
        })
        .nullable()
        .optional()
        .describe(
          "Replaces the current loop pass. items is the batch of the pass; leave it out for a loop that takes one item per pass.",
        ),
      config: z
        .record(z.string(), jsonSchema)
        .optional()
        .describe(
          "Settings to use for this test only, merged over the node's saved settings. Needs the chainos:write scope; without it, leave this out to test the saved settings.",
        ),
      maxChars,
    }),
    annotations: additive,
    run: async (context, args) => {
      assertCanChangeTestConfig(context.scopes, args.config);
      const from = nodeTestSourceOf(args);
      const node = await draftNodeOf(context.userId, args.workflowId, args.node);
      const built = await nodeTest.getNodeTestScope(context.userId, {
        workflowId: args.workflowId,
        nodeId: node.id,
        from,
        runId: args.runId,
      });
      const result = await nodeTest.testNode(context.userId, {
        workflowId: args.workflowId,
        nodeId: node.id,
        scope: {
          trigger: args.trigger === undefined ? built.scope.trigger : args.trigger,
          nodes: { ...built.scope.nodes, ...args.nodes },
          loop: args.loop === undefined ? built.scope.loop : args.loop,
        },
        config: args.config ? { ...node.config, ...args.config } : undefined,
      });
      return {
        node: node.key,
        status: result.status,
        error: result.error,
        handles: result.handles,
        durationMs: result.durationMs,
        input: truncateJson(result.input, args.maxChars),
        output: truncateJson(result.output, args.maxChars),
        warnings: [...built.warnings, ...result.warnings],
      };
    },
  }),
];
