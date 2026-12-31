import { jsonSchema, workflowGraphSchema } from "@repo/engine/graph";
import { z } from "zod";

import { runStatuses, runTriggers, stepStatuses } from "~/lib/db/schema";

import { apiErrorCodes } from "./errors";

export const timestampSchema = z.iso.datetime().describe("A time in ISO 8601, in UTC.");

export function toTimestamp(value: number): string;
export function toTimestamp(value: number | null): string | null;
export function toTimestamp(value: number | null) {
  return value === null ? null : new Date(value).toISOString();
}

export const errorSchema = z.object({
  error: z.object({
    code: z.enum(apiErrorCodes),
    message: z.string(),
    details: z
      .array(z.object({ path: z.string(), message: z.string() }))
      .optional()
      .describe("The fields that were not valid, for invalid_request."),
  }),
});

export const projectSchema = z.object({
  id: z.string(),
  slug: z.string().describe("The project's address in links. Accepted wherever a project id is."),
  name: z.string(),
  timezone: z
    .string()
    .describe(
      "The IANA time zone new Schedule Trigger and Date & Time nodes start with, and the one today() and dates written without a zone are read in.",
    ),
  workflowCount: z.number().int(),
  createdAt: timestampSchema,
});

export const issueSchema = z.object({
  nodeId: z.string().nullable(),
  message: z.string(),
});

const triggerUrlSchema = z.object({
  nodeId: z.string(),
  url: z.string().describe("Starts a run of the published version while the workflow is on."),
  testUrl: z.string().describe("Starts a run of the draft while the editor is listening."),
});

const scheduleSchema = z.object({
  nodeId: z.string(),
  kind: z.enum(["schedule", "poll"]),
  cron: z.string(),
  timezone: z.string(),
  nextRunAt: timestampSchema,
  lastRunAt: timestampSchema.nullable(),
  lastError: z
    .string()
    .nullable()
    .optional()
    .describe("For a poll trigger, the error from its last check."),
});

export const workflowSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  isActive: z.boolean().describe("Whether the workflow is on, so its triggers start runs."),
  isPublished: z.boolean(),
  hasUnpublishedChanges: z.boolean(),
  updatedAt: timestampSchema,
  project: z.object({ slug: z.string(), name: z.string() }),
  lastRun: z.object({ status: z.enum(runStatuses), createdAt: timestampSchema }).nullable(),
});

export const workflowSchema = z.object({
  id: z.string(),
  name: z.string(),
  isActive: z.boolean().describe("Whether the workflow is on, so its triggers start runs."),
  project: z.object({ id: z.string(), slug: z.string(), name: z.string() }),
  revision: z
    .number()
    .int()
    .describe("Goes up each time the draft graph is saved. Send it back when changing the graph."),
  published: z
    .object({ version: z.number().int().nullable(), hasUnpublishedChanges: z.boolean() })
    .nullable()
    .describe("The published version, or null when the workflow was never published."),
  errorWorkflowId: z.string().nullable(),
  graph: workflowGraphSchema,
  issues: z.array(issueSchema).describe("Problems in the draft. Some stop it being published."),
  webhooks: z.array(triggerUrlSchema),
  forms: z.array(triggerUrlSchema),
  schedules: z
    .array(scheduleSchema)
    .describe("Schedules and poll triggers that are armed. Empty unless published and on."),
  editorUrl: z.string(),
});

export const runSchema = z.object({
  id: z.string(),
  workflowId: z.string(),
  workflowName: z.string(),
  project: z.object({ slug: z.string(), name: z.string() }),
  status: z.enum(runStatuses),
  trigger: z.enum(runTriggers).describe("What started the run."),
  triggerNodeId: z.string(),
  error: z.object({ message: z.string(), nodeId: z.string().nullable() }).nullable(),
  createdAt: timestampSchema,
  startedAt: timestampSchema.nullable(),
  finishedAt: timestampSchema.nullable(),
  waitUntil: timestampSchema.nullable(),
});

const attemptSchema = z.object({
  startedAt: timestampSchema,
  finishedAt: timestampSchema,
  error: z.string().nullable().describe("Why the try failed, or null for the try that worked."),
  waitMs: z.number().int().nullable().describe("How long the node waited before the next try."),
  retryAfter: z
    .boolean()
    .describe("The wait came from the service's Retry-After or rate limit headers."),
  notRetried: z
    .string()
    .nullable()
    .describe("Why a failed try was the last one, such as an error that a retry cannot fix."),
});

export const stepSchema = z.object({
  id: z.string(),
  nodeId: z.string(),
  node: z.string().describe("The key of the node that ran."),
  seq: z.number().int(),
  status: z.enum(stepStatuses),
  error: z.string().nullable(),
  startedAt: timestampSchema,
  finishedAt: timestampSchema,
  input: jsonSchema,
  output: jsonSchema,
  approval: z
    .object({
      decision: z.enum(["approved", "rejected"]),
      decidedBy: z.string().nullable().describe("Who decided, or null when nobody answered."),
      via: z.string().describe("Where the decision came from: app, mcp, api or timeout."),
      reason: z.string().nullable(),
      requestedAt: timestampSchema,
      decidedAt: timestampSchema,
    })
    .nullable()
    .describe("The decision on this tool call, when the tool asks for approval."),
  attempts: z
    .array(attemptSchema)
    .nullable()
    .describe(
      "Every try of a node that has retry settings, oldest first, when it took more than one try or a failure was not retried. null when the node ran once.",
    ),
});

const waitSchema = z.object({
  kind: z.enum(["time", "webhook", "form", "workflow", "approval", "retry"]),
  nodeId: z.string(),
  until: timestampSchema.nullable(),
  method: z.string().nullable(),
  resumeUrl: z.string().nullable(),
  resumeFormUrl: z.string().nullable(),
  childRunId: z.string().nullable(),
  approval: z
    .object({
      id: z.string().describe("Send it back with the decision so it applies to this request."),
      tool: z.string().describe("The key of the tool node the agent wants to call."),
      nodeId: z.string(),
      args: jsonSchema.describe("The arguments the agent chose."),
      requestedAt: timestampSchema,
    })
    .nullable()
    .describe("The tool call an AI Agent is waiting to have approved or rejected."),
  retry: z
    .object({
      maxTries: z.number().int(),
      attempts: z.array(attemptSchema).describe("The tries so far, oldest first."),
    })
    .nullable()
    .describe("The node that failed and tries again at until."),
});

export const runDetailSchema = runSchema.extend({
  version: z
    .number()
    .int()
    .nullable()
    .describe("The published version that ran, or null for a draft."),
  replayOf: z.string().nullable().describe("The run this one replays."),
  input: jsonSchema.describe("The trigger data the run started with."),
  waitingFor: waitSchema.nullable().describe("What resumes the run while its status is waiting."),
  steps: z.array(stepSchema),
});

export const waitSecondsSchema = z.coerce.number().int().min(0).max(120);
