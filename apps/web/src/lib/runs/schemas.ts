import { jsonSchema } from "@repo/engine/graph";
import { z } from "zod";

import { runStatuses } from "~/lib/db/schema";

export const listRunsInput = z.object({
  projectSlug: z.string().optional(),
  workflowId: z.string().optional(),
  status: z.enum(runStatuses).optional(),
  cursor: z.string().optional(),
});

export const runIdInput = z.object({ runId: z.string() });

export const startRunInput = z.object({
  workflowId: z.string(),
  triggerNodeId: z.string(),
  mode: z.enum(["draft", "published"]),
  input: jsonSchema.optional(),
});

export const listenForTestWebhookInput = z.object({
  workflowId: z.string(),
  nodeId: z.string(),
});

export const nodeSamplesInput = z.object({ workflowId: z.string() });

export type ListRunsInput = z.infer<typeof listRunsInput>;
export type StartRunInput = z.infer<typeof startRunInput>;
