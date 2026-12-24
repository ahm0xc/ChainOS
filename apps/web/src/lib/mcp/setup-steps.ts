import type { WorkflowGraph } from "@repo/engine/graph";
import { installOf } from "@repo/engine/registry";
import type { RegisteredInstall } from "@repo/engine/registry";
import { permissionLabelOf, setupOf } from "@repo/engine/setup";
import type { SetupNode } from "@repo/engine/setup";

import { setupGuideUrlOf } from "~/lib/plugins/setup-guide";
import type { TemplateRequirements } from "~/lib/templates/sanitize";
import { exampleValuesOf } from "~/lib/workflows/setup-tasks";

export function setupInstructionsOf(install: RegisteredInstall, nodes?: SetupNode[]) {
  const { steps, permissions } = setupOf(install, nodes);
  return {
    plugin: install.plugin.id,
    type: install.name,
    label: install.label,
    permissions: permissions.map(permissionLabelOf),
    steps: steps.map(({ title, body, link }) => ({ title, body, link: link?.url })),
    setupGuide: setupGuideUrlOf(install.setupGuide),
  };
}

export function missingSetupsOf(
  graph: WorkflowGraph,
  requirements: TemplateRequirements,
  missingSlots: string[],
) {
  const installs = new Set(
    requirements.plugins
      .filter((item) => missingSlots.includes(item.slot))
      .flatMap((item) => installOf(item.plugin, item.type) ?? []),
  );
  return [...installs].map((install) => setupInstructionsOf(install, graph.nodes));
}

export function exampleSettingsOf(graph: WorkflowGraph) {
  return exampleValuesOf(graph.nodes).map(({ label, token, places }) => ({
    label,
    example: token,
    nodes: places.map(({ nodeKey, field }) => ({ node: nodeKey, field })),
  }));
}
