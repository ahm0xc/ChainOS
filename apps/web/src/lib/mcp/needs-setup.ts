import type { WorkflowGraph } from "@repo/engine/graph";

import { setupTasksOf } from "~/lib/workflows/setup-tasks";

import type { InstalledPluginRef } from "./node-guide";

type SetupSource = {
  installedPlugins: InstalledPluginRef[];
  secretNames: string[];
  editorUrl: string;
};

export function needsSetupOf(graph: WorkflowGraph, source: SetupSource) {
  const tasks = setupTasksOf({
    graph,
    installed: source.installedPlugins,
    secretNames: source.secretNames,
  });
  const plugins = tasks.connections.map((connection) => ({
    plugin: connection.install.plugin.id,
    type: connection.install.name,
    label: connection.install.label,
    nodes: connection.nodes.map((node) => node.key),
    installed: connection.options.map((option) => ({ id: option.id, name: option.name })),
    connectsInApp: Boolean(connection.install.oauth),
  }));
  const isNeeded = plugins.length > 0 || tasks.secrets.length > 0;
  return {
    plugins,
    secrets: tasks.secrets,
    ...(isNeeded ? { setupUrl: `${source.editorUrl}?setup=true` } : {}),
  };
}
