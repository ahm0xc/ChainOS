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

function loopItemsFrom(loop: GraphNode, roots: Record<string, JsonValue>) {
  const parts = typeof loop.config.items === "string" ? parseTemplate(loop.config.items) : [];
  const [only] = parts;
  const resolved =
    parts.length === 1 && only?.kind === "expression" ? valueAtPath(only.value, roots) : undefined;
  if (Array.isArray(resolved)) return { items: resolved, real: true };
  const sample = sampleOutputOf(loop.type, loop.config);
  return { items: Array.isArray(sample) ? sample : [], real: false };
}

function inputOf(step: RecordedStep | undefined) {
  const input = step?.status === "success" ? step.input : null;
  return typeof input === "object" && input !== null && !Array.isArray(input) ? input : null;
}

// A finished loop recorded the batch size it used, and leaves it out when each pass took one item.
function batchSizeOf(
  loop: GraphNode,
  roots: Record<string, JsonValue>,
  loopStep: RecordedStep | undefined,
) {
  const recorded = inputOf(loopStep);
  const source = loop.config.batchSize ?? 1;
  const parts = typeof source === "string" ? parseTemplate(source) : [];
  const [only] = parts;
  const written =
    parts.length === 1 && only?.kind === "expression" ? valueAtPath(only.value, roots) : source;
  const size = Number(recorded ? (recorded.batchSize ?? 1) : written);
  return Number.isInteger(size) && size > 1 ? size : 1;
}

function passAt(
  loop: GraphNode,
  items: JsonValue[],
  index: number,
  size: number,
): NonNullable<NodeTestScope["loop"]> {
  if (loop.config.mode === "until") return { item: null, index: Math.max(0, index), items: [] };
  const clamped = Math.max(0, Math.min(index, Math.ceil(items.length / size) - 1));
  if (size === 1) return { item: items[clamped] ?? null, index: clamped };
  const batch = items.slice(clamped * size, (clamped + 1) * size);
  return { item: batch[0] ?? null, index: clamped, items: batch };
}

function mockLoopOf(loop: GraphNode, roots: Record<string, JsonValue>): NodeTestScope["loop"] {
  return passAt(loop, loopItemsFrom(loop, roots).items, 0, batchSizeOf(loop, roots, undefined));
}

function recordedItemsOf(step: RecordedStep | undefined) {
  const items = inputOf(step)?.items;
  return Array.isArray(items) ? items : undefined;
}

// Each pass runs every entry node of the loop body once and records a step for
// it, so the entry node with the most steps after the loop's own step tells how
// many passes ran. A loop step is only recorded when the loop ends, so when the
// run failed or was canceled mid-loop the stopped pass is the last one counted.
function recordedLoopOf(
  graph: WorkflowGraph,
  loop: GraphNode,
  steps: RecordedStep[],
  roots: Record<string, JsonValue>,
): { loop: NodeTestScope["loop"]; warning: string } {
  const loopStep = steps.filter((step) => step.nodeId === loop.id).at(-1);
  const entries = new Set(
    graph.edges
      .filter((edge) => edge.source === loop.id && edge.sourceHandle === "each")
      .map((edge) => edge.target),
  );
  const counts = new Map<string, number>();
  for (const step of steps) {
    if (!entries.has(step.nodeId) || (loopStep && step.seq <= loopStep.seq)) continue;
    counts.set(step.nodeId, (counts.get(step.nodeId) ?? 0) + 1);
  }
  const passes = Math.max(0, ...counts.values());

  const size = batchSizeOf(loop, roots, loopStep);
  if (loop.config.mode === "until") {
    return {
      loop: passAt(loop, [], passes - 1, size),
      warning: `The loop ${loop.key} repeats until its condition is true, so loop.index is the last pass it ran in that run.`,
    };
  }

  const finishedItems = recordedItemsOf(loopStep);
  const finishedPasses = finishedItems ? Math.ceil(finishedItems.length / size) : 0;
  if (finishedItems && finishedPasses > 0 && passes <= finishedPasses) {
    const ranPasses = passes > 0 ? passes : finishedPasses;
    const pass = passAt(loop, finishedItems, ranPasses - 1, size);
    return {
      loop: pass,
      warning:
        ranPasses < finishedPasses
          ? `The loop ${loop.key} was stopped after pass ${pass.index + 1} of ${finishedPasses} in that run, so loop.item is the item of that pass.`
          : `The loop ${loop.key} went through all its items in that run, so loop.item is its last item, the pass the nodes inside it recorded last.`,
    };
  }

  const stoppedPasses = finishedItems ? passes - finishedPasses : passes;
  const { items, real } = loopItemsFrom(loop, roots);
  const pass = passAt(loop, items, stoppedPasses - 1, size);
  if (!real) {
    return {
      loop: pass,
      warning: `The items of the loop ${loop.key} were not found in that run, so loop.item is an example value.`,
    };
  }
  return {
    loop: pass,
    warning:
      stoppedPasses > 0
        ? `The loop ${loop.key} stopped on pass ${pass.index + 1} in that run, so loop.item is the item of that pass.`
        : `The nodes inside the loop ${loop.key} did not run in that run, so loop.item is its first item.`,
  };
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
  const steps = [...recorded.steps].sort((a, b) => a.seq - b.seq);
  const lastSuccess = new Map<string, RecordedStep>();
  for (const step of steps) {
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
    const built = recordedLoopOf(graph, placement.loop, steps, { trigger, nodes });
    loop = built.loop;
    warnings.push(built.warning);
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
