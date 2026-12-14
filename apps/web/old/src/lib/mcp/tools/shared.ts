import { z } from "zod";

export const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
export const additive = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
} as const;
export const idempotent = { ...additive, idempotentHint: true } as const;
export const destructive = {
  readOnlyHint: false,
  destructiveHint: true,
  openWorldHint: false,
} as const;

export const projectRef = z
  .string()
  .min(1)
  .describe("Project id or slug, as returned by list_projects.");

export const workflowId = z.string().min(1).describe("Workflow id, as returned by list_workflows.");
