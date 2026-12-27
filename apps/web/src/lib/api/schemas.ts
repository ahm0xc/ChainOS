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
});

const waitSchema = z.object({
  kind: z.enum(["time", "webhook", "form", "workflow"]),
  nodeId: z.string(),
  until: timestampSchema.nullable(),
  method: z.string().nullable(),
  resumeUrl: z.string().nullable(),
  resumeFormUrl: z.string().nullable(),
  childRunId: z.string().nullable(),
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
