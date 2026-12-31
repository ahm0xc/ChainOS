import { workflowGraphSchema } from "@repo/engine/graph";
import { z } from "zod";

import { workflowNameSchema } from "~/lib/workflows/schemas";

import { templateCategories } from "./categories";
import type { TemplateRequirementNotes } from "./sanitize";

export const templateSummarySchema = z.string().trim().min(1).max(160);
export const templateDescriptionSchema = z.string().max(20_000);
export const templateCreatorNameSchema = z.string().trim().min(1).max(80);
export const templateCategorySchema = z.enum(templateCategories);
export const templateNoteSchema = z.string().trim().max(160);

export const templateRequirementNotesSchema: z.ZodType<TemplateRequirementNotes> = z.object({
  plugins: z.record(z.string().max(80), templateNoteSchema),
  secrets: z.record(z.string().max(64), templateNoteSchema),
});

export const templateRequirementsSchema = z.object({
  plugins: z.array(
    z.object({
      slot: z.string().min(1).max(80),
      plugin: z.string().min(1).max(64),
      type: z.string().min(1).max(64),
      label: z.string().min(1).max(80),
    }),
  ),
  secrets: z.array(z.string().min(1).max(64)),
  nodeTypes: z.array(z.string().min(1).max(128)),
  hosts: z.array(z.string().min(1).max(253)),
  codeNodeCount: z.number().int().nonnegative(),
  needsWorkflowChoice: z.number().int().nonnegative(),
});

export const templatePayloadSchema = z.object({
  format: z.literal("chainos-template"),
  formatVersion: z.literal(1),
  name: workflowNameSchema,
  summary: templateSummarySchema,
  description: templateDescriptionSchema,
  category: templateCategorySchema.nullable(),
  creatorName: templateCreatorNameSchema,
  graph: workflowGraphSchema,
  requirements: templateRequirementsSchema,
  requirementNotes: templateRequirementNotesSchema,
});

export const workflowFilePayloadSchema = z.object({
  format: z.literal("chainos-workflow"),
  formatVersion: z.literal(1),
  name: workflowNameSchema,
  graph: workflowGraphSchema,
  requirements: templateRequirementsSchema,
});

export const portablePayloadSchema = z.discriminatedUnion("format", [
  templatePayloadSchema,
  workflowFilePayloadSchema,
]);

export const workflowIdInput = z.object({ workflowId: z.string() });
export const templateIdInput = z.object({ templateId: z.string() });
export const templateTokenInput = z.object({ token: z.string().min(1).max(128) });
export const templateViewInput = templateTokenInput.extend({
  prefer: z.enum(["link", "directory"]),
});

export const createTemplateInput = z.object({
  workflowId: z.string(),
  name: workflowNameSchema.optional(),
  summary: templateSummarySchema,
  description: templateDescriptionSchema.optional(),
  category: templateCategorySchema.nullable().optional(),
  creatorName: templateCreatorNameSchema.optional(),
  requirementNotes: templateRequirementNotesSchema.optional(),
  acknowledgeWarnings: z.boolean().optional(),
});

export const updateTemplateVersionInput = z.object({
  templateId: z.string(),
  acknowledgeWarnings: z.boolean().optional(),
});

export const updateTemplateDetailsInput = z.object({
  templateId: z.string(),
  name: workflowNameSchema.optional(),
  summary: templateSummarySchema.optional(),
  description: templateDescriptionSchema.optional(),
  category: templateCategorySchema.nullable().optional(),
  creatorName: templateCreatorNameSchema.optional(),
  requirementNotes: templateRequirementNotesSchema.optional(),
  acknowledgeWarnings: z.boolean().optional(),
});

export const previewTemplateTextLeaksInput = z.object({
  workflowId: z.string().optional(),
  templateId: z.string().optional(),
  name: z.string().optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
  creatorName: z.string().optional(),
  requirementNotes: templateRequirementNotesSchema.optional(),
});

export const setTemplateSharedInput = z.object({
  templateId: z.string(),
  isShared: z.boolean(),
});

export const setTemplateListingInput = z.object({
  templateId: z.string(),
  wantsListing: z.boolean(),
});

export const templateVersionIdInput = z.object({ versionId: z.string() });

export const decideTemplateReviewInput = z.discriminatedUnion("decision", [
  z.object({ versionId: z.string(), decision: z.literal("approved") }),
  z.object({
    versionId: z.string(),
    decision: z.literal("rejected"),
    note: z.string().trim().min(1).max(1000),
  }),
]);

export const listDirectoryInput = z.object({
  category: templateCategorySchema.optional(),
  query: z.string().trim().max(160).optional(),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export const importTemplateInput = z.object({
  token: z.string().min(1).max(128),
  projectId: z.string(),
  name: workflowNameSchema.optional(),
  source: z.enum(["link", "directory"]).optional(),
});

export const importTemplatePayloadInput = z.object({
  payload: portablePayloadSchema,
  projectId: z.string(),
  name: workflowNameSchema.optional(),
});

export const exportWorkflowFileInput = z.object({
  workflowId: z.string(),
  acknowledgeWarnings: z.boolean().optional(),
});

export type CreateTemplateInput = z.infer<typeof createTemplateInput>;
export type UpdateTemplateDetailsInput = Omit<
  z.infer<typeof updateTemplateDetailsInput>,
  "templateId"
>;
export type DecideTemplateReviewInput = z.infer<typeof decideTemplateReviewInput>;
export type ListDirectoryInput = z.infer<typeof listDirectoryInput>;
export type ImportTemplateInput = z.infer<typeof importTemplateInput>;
export type ImportTemplatePayloadInput = z.infer<typeof importTemplatePayloadInput>;
export type TemplatePayload = z.infer<typeof templatePayloadSchema>;
export type WorkflowFilePayload = z.infer<typeof workflowFilePayloadSchema>;
export type PortablePayload = z.infer<typeof portablePayloadSchema>;
export type ExportWorkflowFileInput = z.infer<typeof exportWorkflowFileInput>;
