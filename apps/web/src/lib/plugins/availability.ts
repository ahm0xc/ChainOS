import type { GraphNode } from "@repo/engine/graph";
import { installedPluginField, installs, nodeOf } from "@repo/engine/registry";

export type InstalledKind = { plugin: string; type: string };

export function installedPluginIdOf(node: GraphNode) {
  const id = node.config[installedPluginField];
  return typeof id === "string" && id ? id : null;
}

export function missingInstallOf(nodeType: string, installed: readonly InstalledKind[]) {
  const definition = nodeOf(nodeType);
  if (!definition || definition.plugin.isCore) return null;
  const pluginId = definition.plugin.id;
  const needed = definition.install;
  if (needed) {
    const found = installed.some((item) => item.plugin === pluginId && item.type === needed.name);
    return found ? null : { plugin: definition.plugin, label: needed.label };
  }
  const needsSetup = installs.some((item) => item.plugin.id === pluginId);
  const found = !needsSetup || installed.some((item) => item.plugin === pluginId);
  return found ? null : { plugin: definition.plugin, label: definition.plugin.name };
}

export function isNodeAvailable(nodeType: string, installed: readonly InstalledKind[]) {
  return nodeOf(nodeType) !== null && missingInstallOf(nodeType, installed) === null;
}
