import type { NodeTestScope } from "@repo/engine";
import { parseTemplate } from "@repo/engine/expressions";
import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { isTriggerType, sampleOutputOf } from "@repo/engine/registry";

import { availableTo, enclosingLoopOf, upstreamOf } from "~/lib/expressions/graph-scope";

export type NodeTestScopeResult = { scope: NodeTestScope; warnings: string[] };

export type RecordedStep = {
  nodeId: string;
  seq: number;
  status: "success" | "error";
  input: JsonValue;
  output: JsonValue;
};

export type RecordedRun = { input: JsonValue; steps: RecordedStep[] };

const exampleWarning =
  "These are example values, not real data. Edit them, or build the input from a past run, to test with real values.";
const pathPattern = /^(trigger|nodes)((?:\??\.[A-Za-z_$][\w$]*|\[\d+\])*)$/;
const segmentPattern = /\??\.([A-Za-z_$][\w$]*)|\[(\d+)\]/g;

function placementOf(graph: WorkflowGraph, nodeId: string) {
  const upstream = upstreamOf(nodeId, graph.edges);
  const available = availableTo(nodeId, graph.nodes, graph.edges, upstream);
  return {
    upstream,
    nodes: graph.nodes.filter(
      (node) => node.id !== nodeId && available.has(node.id) && !isTriggerType(node.type),
    ),
    loop: enclosingLoopOf(nodeId, graph.nodes, graph.edges, upstream),
  };
}

function mockTriggerOf(graph: WorkflowGraph, upstream: Set<string>): JsonValue {
  const triggers = graph.nodes.filter((node) => isTriggerType(node.type));
  const trigger = triggers.find((node) => upstream.has(node.id)) ?? triggers[0];
  return trigger ? (sampleOutputOf(trigger.type, trigger.config) ?? {}) : {};
}

function valueAtPath(expression: string, roots: Record<string, JsonValue>) {
  const match = pathPattern.exec(expression.trim());
  if (!match) return undefined;
  let current: JsonValue | undefined = roots[match[1]!];
  for (const segment of match[2]!.matchAll(segmentPattern)) {
    if (current === null || typeof current !== "object") return undefined;
    current = Array.isArray(current)
      ? segment[2] !== undefined
        ? current[Number(segment[2])]
        : undefined
      : current[segment[1] ?? segment[2]!];
  }
  return current;
}

function mockLoopOf(loop: GraphNode, roots: Record<string, JsonValue>): NodeTestScope["loop"] {
  const parts = typeof loop.config.items === "string" ? parseTemplate(loop.config.items) : [];
  const [only] = parts;
  const resolved =
    parts.length === 1 && only?.kind === "expression" ? valueAtPath(only.value, roots) : undefined;
  const items = Array.isArray(resolved) ? resolved : sampleOutputOf(loop.type, loop.config);
  return { item: Array.isArray(items) ? (items[0] ?? null) : null, index: 0 };
}

function isCut(value: JsonValue) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    value.truncated === true &&
    typeof value.preview === "string"
  );
}

function listOf(keys: string[]) {
  return keys.length === 1 ? keys[0]! : `${keys.slice(0, -1).join(", ")} and ${keys.at(-1)}`;
}

export function mockNodeTestScope(graph: WorkflowGraph, nodeId: string): NodeTestScopeResult {
  const placement = placementOf(graph, nodeId);
  const trigger = mockTriggerOf(graph, placement.upstream);
  const nodes = Object.fromEntries(
    placement.nodes.map((node) => [node.key, sampleOutputOf(node.type, node.config)]),
  );
  const loop = placement.loop ? mockLoopOf(placement.loop, { trigger, nodes }) : null;
  return { scope: { trigger, nodes, loop }, warnings: [exampleWarning] };
}

export function runNodeTestScope(
  graph: WorkflowGraph,
  nodeId: string,
  recorded: RecordedRun,
): NodeTestScopeResult {
  const placement = placementOf(graph, nodeId);
  const warnings: string[] = [];
  const lastSuccess = new Map<string, RecordedStep>();
  const lastAny = new Map<string, RecordedStep>();
  for (const step of [...recorded.steps].sort((a, b) => a.seq - b.seq)) {
    lastAny.set(step.nodeId, step);
    if (step.status === "success") lastSuccess.set(step.nodeId, step);
  }

  const trigger = recorded.input;
  const cut: string[] = isCut(trigger) ? ["the trigger"] : [];
  const missing: string[] = [];
  const nodes: Record<string, JsonValue> = {};
  for (const node of placement.nodes) {
    const step = lastSuccess.get(node.id);
    if (!step) {
      missing.push(node.key);
      nodes[node.key] = sampleOutputOf(node.type, node.config);
      continue;
    }
    nodes[node.key] = step.output;
    if (isCut(step.output)) cut.push(node.key);
  }

  let loop: NodeTestScope["loop"] = null;
  if (placement.loop) {
    const recordedInput = lastAny.get(placement.loop.id)?.input;
    const items =
      typeof recordedInput === "object" && recordedInput !== null && !Array.isArray(recordedInput)
        ? recordedInput.items
        : undefined;
    if (Array.isArray(items) && items.length > 0) {
      loop = { item: items.at(-1) ?? null, index: items.length - 1 };
      warnings.push(
        `loop.item is the last item of the loop ${placement.loop.key}, because the nodes inside it recorded their last pass.`,
      );
    } else {
      loop = mockLoopOf(placement.loop, { trigger, nodes });
      warnings.push(
        `The items of the loop ${placement.loop.key} were not found in that run, so loop.item is an example value.`,
      );
    }
  }

  if (missing.length > 0) {
    warnings.push(
      `${listOf(missing)} did not finish successfully in that run, so example values are used for ${missing.length === 1 ? "it" : "them"}.`,
    );
  }
  if (cut.length > 0) {
    warnings.push(
      `The value of ${listOf(cut)} was too large to store in full, so only a cut preview is used. Replace it with the full value if the node needs it.`,
    );
  }
  const text = JSON.stringify({ trigger, nodes, loop });
  if (text.includes("[secret]")) {
    warnings.push(
      "Secret values were hidden when the run was saved and appear as [secret]. Replace them if the node needs the real value.",
    );
  }
  if (text.includes("bytes of file data are not recorded]")) {
    warnings.push(
      "Files from past runs are not kept, so file contents appear as a placeholder. Use a fresh file if the node needs one.",
    );
  }
  return { scope: { trigger, nodes, loop }, warnings };
}
