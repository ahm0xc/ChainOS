import type { WorkflowGraph } from "./graph.ts";
import { installedPluginField, registry as builtInRegistry } from "./plugins/registry.ts";
import type { Registry } from "./plugins/registry.ts";

export type GraphIssue = { nodeId: string | null; message: string };

export function validateGraph(
  graph: WorkflowGraph,
  registry: Registry = builtInRegistry,
): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const ids = new Set(graph.nodes.map((node) => node.id));
  const keys = new Set<string>();

  for (const node of graph.nodes) {
    if (keys.has(node.key)) {
      issues.push({ nodeId: node.id, message: `Two nodes share the key ${node.key}.` });
    }
    keys.add(node.key);
  }

  for (const node of graph.nodes) {
    if (registry.nodeOf(node.type)) continue;
    issues.push({
      nodeId: node.id,
      message: `${node.key} is a ${node.type} node, which is not available. Remove it or replace it with another node.`,
    });
  }

  const triggers = graph.nodes.filter((node) => registry.isTriggerType(node.type));
  if (triggers.length === 0) {
    issues.push({ nodeId: null, message: "Add a trigger to start the workflow." });
  }
  if (triggers.filter((node) => node.type === "manual_trigger").length > 1) {
    issues.push({ nodeId: null, message: "A workflow can have only one Manual Trigger." });
  }

  for (const node of graph.nodes) {
    const definition = registry.nodeOf(node.type);
    if (!definition) continue;
    const reason = definition.validate(node.config);
    if (reason) issues.push({ nodeId: node.id, message: `${node.key}: ${reason}` });
    if (definition.install && !node.config[installedPluginField]) {
      issues.push({
        nodeId: node.id,
        message: `${node.key}: Choose a ${definition.install.label} plugin.`,
      });
    }
  }

  for (const edge of graph.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      issues.push({
        nodeId: null,
        message: "A connection points at a node that no longer exists.",
      });
      continue;
    }
    const target = graph.nodes.find((node) => node.id === edge.target);
    if (target && registry.isTriggerType(target.type)) {
      issues.push({ nodeId: target.id, message: "A trigger cannot have an incoming connection." });
    }
  }

  if (hasCycle(graph)) {
    issues.push({
      nodeId: null,
      message: "The workflow has a cycle. Use a Loop node to repeat steps.",
    });
  }

  return issues;
}

export function hasCycle(graph: WorkflowGraph) {
  const outgoing = new Map<string, string[]>();
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge.target);
    outgoing.set(edge.source, list);
  }

  const state = new Map<string, "visiting" | "done">();

  function visit(id: string): boolean {
    const current = state.get(id);
    if (current === "visiting") return true;
    if (current === "done") return false;
    state.set(id, "visiting");
    for (const next of outgoing.get(id) ?? []) {
      if (visit(next)) return true;
    }
    state.set(id, "done");
    return false;
  }

  return graph.nodes.some((node) => visit(node.id));
}
