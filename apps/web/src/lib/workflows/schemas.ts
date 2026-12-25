import { workflowGraphSchema } from "@repo/engine/graph";
import { z } from "zod";

export const workflowNameSchema = z.string().trim().min(1).max(80);

export const listWorkflowsInput = z.object({ projectSlug: z.string().optional() });

export const createWorkflowInput = z.object({
  projectId: z.string(),
  name: workflowNameSchema.optional(),
});

export const workflowIdInput = z.object({ workflowId: z.string() });

export const publishWorkflowInput = z.object({
  workflowId: z.string(),
  updateTemplate: z.boolean().optional(),
  acknowledgeWarnings: z.boolean().optional(),
});

export const saveDraftInput = z.object({
  workflowId: z.string(),
  revision: z.number().int(),
  graph: workflowGraphSchema,
});

export const renameWorkflowInput = z.object({
  workflowId: z.string(),
  name: workflowNameSchema,
});

export const setErrorWorkflowInput = z.object({
  workflowId: z.string(),
  errorWorkflowId: z.string().nullable(),
});

export const setWorkflowActiveInput = z.object({
  workflowId: z.string(),
  isActive: z.boolean(),
});

export const moveWorkflowInput = z.object({
  workflowId: z.string(),
  projectId: z.string(),
});

export type CreateWorkflowInput = z.infer<typeof createWorkflowInput>;
export type SaveDraftInput = z.infer<typeof saveDraftInput>;
