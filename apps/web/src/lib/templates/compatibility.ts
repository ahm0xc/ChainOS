import type { WorkflowGraph } from "@repo/engine/graph";
import { nodeOf } from "@repo/engine/registry";

import type { TemplateRequirements } from "./sanitize";

export function missingNodeTypesOf(
  graph: WorkflowGraph,
  requirements: Pick<TemplateRequirements, "nodeTypes">,
) {
  const types = new Set([...requirements.nodeTypes, ...graph.nodes.map((node) => node.type)]);
  return [...types].filter((type) => !nodeOf(type)).sort();
}

export function unsupportedTemplateMessage(missing: string[]) {
  const named = missing.join(", ");
  return missing.length === 1
    ? `This template needs a newer version of ChainOS. Missing node type: ${named}.`
    : `This template needs a newer version of ChainOS. Missing node types: ${named}.`;
}

export function assertSupportedTemplate(
  graph: WorkflowGraph,
  requirements: Pick<TemplateRequirements, "nodeTypes">,
) {
  const missing = missingNodeTypesOf(graph, requirements);
  if (missing.length > 0) throw new Error(unsupportedTemplateMessage(missing));
  return missing;
}
