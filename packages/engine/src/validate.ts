import type { WorkflowGraph } from "./graph.ts";
import { installedPluginField, registry as builtInRegistry } from "./plugins/registry.ts";
import type { Registry } from "./plugins/registry.ts";
import { toolNodeIdsOf } from "./tools.ts";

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
    const source = graph.nodes.find((node) => node.id === edge.source);
    const handles = source && registry.nodeOf(source.type) ? registry.nodeHandlesOf(source) : [];
    if (
      source &&
      handles.length > 0 &&
      !handles.some((handle) => handle.id === edge.sourceHandle)
    ) {
      issues.push({
        nodeId: source.id,
        message: `${source.key}: A connection leaves the output ${edge.sourceHandle}, which this node no longer has. Remove the connection or draw it from another output.`,
      });
    }
    const target = graph.nodes.find((node) => node.id === edge.target);
    if (target && registry.isTriggerType(target.type)) {
      issues.push({ nodeId: target.id, message: "A trigger cannot have an incoming connection." });
    }
  }

  issues.push(...toolIssuesOf(graph, registry));
  issues.push(...loopStopIssuesOf(graph, registry));

  if (hasCycle(graph)) {
    issues.push({
      nodeId: null,
      message: "The workflow has a cycle. Use a Loop node to repeat steps.",
    });
  }

  return issues;
}

function loopStopIssuesOf(graph: WorkflowGraph, registry: Registry): GraphIssue[] {
  const isCore = (type: string) => registry.nodeOf(type)?.plugin.isCore === true;
  const stops = graph.nodes.filter((node) => node.type === "stop_loop" && isCore(node.type));
  if (stops.length === 0) return [];
  const inLoop = new Set<string>();
  const pending = graph.edges
    .filter((edge) => {
      const source = graph.nodes.find((node) => node.id === edge.source);
      return source?.type === "loop" && isCore(source.type) && edge.sourceHandle === "each";
    })
    .map((edge) => edge.target);
  while (pending.length > 0) {
    const id = pending.pop()!;
    if (inLoop.has(id)) continue;
    inLoop.add(id);
    for (const edge of graph.edges) if (edge.source === id) pending.push(edge.target);
  }
  return stops
    .filter((node) => !inLoop.has(node.id))
    .map((node) => ({
      nodeId: node.id,
      message: `${node.key}: Stop Loop only works after the Each output of a Loop.`,
    }));
}

function toolIssuesOf(graph: WorkflowGraph, registry: Registry): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const byId = new Map(graph.nodes.map((node) => [node.id, node]));
  const toolHandleOf = (id: string) => {
    const node = byId.get(id);
    return node ? (registry.nodeOf(node.type)?.toolHandle ?? null) : null;
  };
  const toolIds = toolNodeIdsOf(graph, registry);
  for (const id of toolIds) {
    const tool = byId.get(id);
    const definition = tool ? registry.nodeOf(tool.type) : null;
    if (!tool || !definition || definition.isTrigger) continue;
    const issue = (message: string) =>
      issues.push({ nodeId: id, message: `${tool.key}: ${message}` });
    if (tool.type === "loop" && definition.plugin.isCore) {
      issue("A Loop cannot be an agent's tool.");
    } else if (tool.type === "stop_loop" && definition.plugin.isCore) {
      issue("Stop Loop cannot be an agent's tool.");
    } else if (definition.suspends) {
      issue(`${definition.label} pauses the run, so it cannot be an agent's tool.`);
    }
    const nestedAgent = tool.needsApproval
      ? graph.edges
          .filter((edge) => edge.target === id && edge.sourceHandle === toolHandleOf(edge.source))
          .map((edge) => byId.get(edge.source))
          .find((agent) => agent && toolIds.has(agent.id))
      : undefined;
    if (nestedAgent) {
      issue(
        `Approval cannot be asked for inside ${nestedAgent.key}, because another agent uses it as a tool. Ask for approval on ${nestedAgent.key} instead.`,
      );
    }
    const strayIncoming = graph.edges.some(
      (edge) => edge.target === id && edge.sourceHandle !== toolHandleOf(edge.source),
    );
    if (strayIncoming) {
      issue("A tool can only be connected to an agent's Tools output.");
    }
    const ownHandle = definition.toolHandle;
    const strayOutgoing = graph.edges.some(
      (edge) => edge.source === id && edge.sourceHandle !== ownHandle,
    );
    if (strayOutgoing) {
      issue(
        "A tool cannot lead to another node, because its result goes back to the agent. Connect the next node to the agent's Done output.",
      );
    }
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
