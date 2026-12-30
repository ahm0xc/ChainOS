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
    const target = graph.nodes.find((node) => node.id === edge.target);
    if (target && registry.isTriggerType(target.type)) {
      issues.push({ nodeId: target.id, message: "A trigger cannot have an incoming connection." });
    }
  }

  issues.push(...inputIssuesOf(graph, registry));
  issues.push(...toolIssuesOf(graph, registry));

  if (hasCycle(graph)) {
    issues.push({
      nodeId: null,
      message: "The workflow has a cycle. Use a Loop node to repeat steps.",
    });
  }

  return issues;
}

function inputIssuesOf(graph: WorkflowGraph, registry: Registry): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const keyOf = new Map(graph.nodes.map((node) => [node.id, node.key]));
  for (const node of graph.nodes) {
    const inputs = registry.nodeOf(node.type)?.inputs?.(node.config);
    if (!inputs) continue;
    const incoming = graph.edges.filter((edge) => edge.target === node.id);
    const issue = (message: string) =>
      issues.push({ nodeId: node.id, message: `${node.key}: ${message}` });
    for (const edge of incoming) {
      if (inputs.some((input) => input.id === edge.targetHandle)) continue;
      issue(
        `${keyOf.get(edge.source) ?? "A node"} is connected to this node but not to one of its inputs. Connect it to ${inputs.map((input) => input.label).join(" or ")}.`,
      );
    }
    for (const input of inputs) {
      const count = incoming.filter((edge) => edge.targetHandle === input.id).length;
      if (count === 0) {
        issue(`Nothing is connected to the input ${input.label}. Connect a node or remove it.`);
      }
      if (count > 1) {
        issue(
          `The input ${input.label} has ${count} connections. An input takes one, so add an input for each.`,
        );
      }
    }
  }
  return issues;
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
