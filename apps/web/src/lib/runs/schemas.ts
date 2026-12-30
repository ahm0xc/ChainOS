import { jsonSchema } from "@repo/engine/graph";
import { z } from "zod";

import { runStatuses } from "~/lib/db/schema";

import { approvalReasonMax } from "./types";

export const listRunsInput = z.object({
  projectSlug: z.string().optional(),
  workflowId: z.string().optional(),
  status: z.enum(runStatuses).optional(),
  cursor: z.string().optional(),
});

export const runIdInput = z.object({ runId: z.string() });

export const decideApprovalInput = z.object({
  runId: z.string(),
  approvalId: z.string(),
  decision: z.enum(["approve", "reject"]),
  reason: z.string().max(approvalReasonMax).optional(),
});

export const startRunInput = z.object({
  workflowId: z.string(),
  triggerNodeId: z.string(),
  mode: z.enum(["draft", "published"]),
  input: jsonSchema.optional(),
});

export const replayRunInput = z.object({
  runId: z.string(),
  mode: z.enum(["same", "draft"]),
});

export const listenForTestWebhookInput = z.object({
  workflowId: z.string(),
  nodeId: z.string(),
});

export const nodeSamplesInput = z.object({ workflowId: z.string() });

export const nodeTestScopeSchema = z.object({
  trigger: jsonSchema,
  nodes: z.record(z.string(), jsonSchema),
  loop: z
    .object({
      item: jsonSchema,
      index: z.number().int().min(0),
      items: z.array(jsonSchema).optional(),
    })
    .nullable(),
});

export const nodeTestScopeInput = z.object({
  workflowId: z.string(),
  nodeId: z.string(),
  from: z.enum(["mock", "run"]),
  runId: z.string().optional(),
});

export const testNodeInput = z.object({
  workflowId: z.string(),
  nodeId: z.string(),
  scope: nodeTestScopeSchema,
  config: z.record(z.string(), jsonSchema).optional(),
});

export type ListRunsInput = z.infer<typeof listRunsInput>;
export type StartRunInput = z.infer<typeof startRunInput>;
export type ReplayRunInput = z.infer<typeof replayRunInput>;
export type NodeTestScopeInput = z.infer<typeof nodeTestScopeInput>;
export type TestNodeInput = z.infer<typeof testNodeInput>;
