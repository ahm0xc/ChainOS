import type { WorkflowGraph } from "@repo/engine/graph";

import type { TemplateCategory } from "./categories";
import type { TemplateRequirementNotes, TemplateRequirements } from "./sanitize";
import { portablePayloadSchema, templatePayloadSchema, workflowFilePayloadSchema } from "./schemas";
import type { TemplatePayload, WorkflowFilePayload } from "./schemas";

export { portablePayloadSchema, templatePayloadSchema, workflowFilePayloadSchema };

export function templatePayloadOf(input: {
  name: string;
  summary: string;
  description: string;
  category: string | null;
  creatorName: string;
  graph: WorkflowGraph;
  requirements: TemplateRequirements;
  requirementNotes: TemplateRequirementNotes;
}): TemplatePayload {
  return templatePayloadSchema.parse({
    format: "chainos-template",
    formatVersion: 1,
    name: input.name,
    summary: input.summary,
    description: input.description,
    category: (input.category as TemplateCategory | null) ?? null,
    creatorName: input.creatorName,
    graph: input.graph,
    requirements: input.requirements,
    requirementNotes: input.requirementNotes,
  });
}

export function workflowFilePayloadOf(input: {
  name: string;
  graph: WorkflowGraph;
  requirements: TemplateRequirements;
}): WorkflowFilePayload {
  return workflowFilePayloadSchema.parse({
    format: "chainos-workflow",
    formatVersion: 1,
    name: input.name,
    graph: input.graph,
    requirements: input.requirements,
  });
}
