import type { WorkflowGraph } from "@repo/engine/graph";
import { installFieldOf, nodeOf } from "@repo/engine/registry";

import { isValidSlotPlaceholder, slotOfKind } from "~/lib/templates/sanitize";

type ProjectInstall = { id: string; plugin: string; type: string; name: string };

export function graphWithInstallsOf(
  graph: WorkflowGraph,
  sourceInstalls: ProjectInstall[],
  targetInstalls: ProjectInstall[],
) {
  let changed = false;
  const nodes = graph.nodes.map((node) => {
    const field = installFieldOf(node.type);
    const installId = field ? node.config[field] : null;
    if (field && typeof installId === "string" && installId) {
      const isCredential = nodeOf(node.type)?.credentialField === field;
      if (isCredential && isValidSlotPlaceholder(installId)) return node;
      const source = sourceInstalls.find((item) => item.id === installId);
      const match = source
        ? targetInstalls.find(
            (item) =>
              item.plugin === source.plugin &&
              item.type === source.type &&
              item.name === source.name,
          )
        : undefined;
      if (match?.id === installId) return node;
      // An empty credential means no authentication, so a missing one keeps a value that stops the node.
      const missing = isCredential
        ? source
          ? slotOfKind(source.plugin, source.type)
          : installId
        : "";
      if (!match && missing === installId) return node;
      changed = true;
      return { ...node, config: { ...node.config, [field]: match?.id ?? missing } };
    }
    if (node.type === "run_workflow" && node.config.workflowId) {
      changed = true;
      return { ...node, config: { ...node.config, workflowId: "" } };
    }
    return node;
  });
  return { graph: { ...graph, nodes }, changed };
}
