import { installOf, installedPluginField, nodeOf } from "@repo/engine/registry";

import { slotKindOf } from "~/lib/templates/sanitize";

import type { InstalledPluginOption } from "./config-fields";
import type { FlowNode } from "./graph-model";

export function assignMissingPlugins(
  nodes: FlowNode[],
  installed: InstalledPluginOption[],
  { plugin, type, id }: { plugin: string; type: string; id: string },
  askedByNodeId?: string,
) {
  const installedIds = new Set(installed.map((item) => item.id));
  return nodes.map((node) => {
    const definition = nodeOf(node.data.nodeType);
    const credentialField = definition?.credentialField;
    if (credentialField) {
      const current = node.data.config[credentialField];
      const isAsked = node.id === askedByNodeId && Boolean(installOf(plugin, type)?.httpAuth);
      const isSet = typeof current === "string" && installedIds.has(current);
      const wanted = isSet ? null : slotKindOf(current);
      if (!isAsked && !(wanted?.plugin === plugin && wanted.type === type)) return node;
      return {
        ...node,
        data: { ...node.data, config: { ...node.data.config, [credentialField]: id } },
      };
    }
    if (!definition?.install) return node;
    if (definition.plugin.id !== plugin || definition.install.name !== type) return node;
    const current = node.data.config[installedPluginField];
    if (typeof current === "string" && installedIds.has(current)) return node;
    return {
      ...node,
      data: {
        ...node.data,
        config: { ...node.data.config, [installedPluginField]: id },
      },
    };
  });
}
