import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";

import { reachableFrom } from "~/lib/expressions/graph-scope";

export type StepPass = { loopKey: string; pass: number };

type PassStep = { id: string; nodeId: string; seq: number; output: JsonValue; input: JsonValue };

type GraphNode = WorkflowGraph["nodes"][number];

function compareNodes(a: GraphNode, b: GraphNode) {
  return a.position.x - b.position.x || a.position.y - b.position.y || a.id.localeCompare(b.id);
}

// A loop's step takes its number when the loop starts and the first node of every pass takes a
// later one, so the steps of that node, counted from the loop's own step, mark where passes begin.
function passStartsOf(loopSteps: PassStep[], entrySteps: PassStep[]) {
  const starts: { seq: number; pass: number }[] = [];
  let invocation = -1;
  let pass = 0;
  let size = Number.POSITIVE_INFINITY;
  for (const step of entrySteps) {
    const current = loopSteps.filter((loopStep) => loopStep.seq < step.seq).length - 1;
    if (current !== invocation) {
      const finished = loopSteps[current]?.output;
      invocation = current;
      pass = 0;
      size = Array.isArray(finished) ? finished.length : Number.POSITIVE_INFINITY;
    } else if (pass >= size) {
      pass = 0;
      size = Number.POSITIVE_INFINITY;
    }
    starts.push({ seq: step.seq, pass });
    pass++;
  }
  return starts;
}

export function stepPassesOf(graph: WorkflowGraph, steps: PassStep[]) {
  const sorted = [...steps].sort((a, b) => a.seq - b.seq);
  const loops = graph.nodes
    .filter((node) => node.type === "loop")
    .flatMap((loop) => {
      const entries = graph.edges
        .filter((edge) => edge.source === loop.id && edge.sourceHandle === "each")
        .flatMap((edge) => graph.nodes.filter((node) => node.id === edge.target))
        .sort(compareNodes);
      const [entry] = entries;
      if (!entry) return [];
      const body = reachableFrom(
        entries.map((node) => node.id),
        graph.edges,
      );
      const starts = passStartsOf(
        sorted.filter((step) => step.nodeId === loop.id),
        sorted.filter((step) => step.nodeId === entry.id),
      );
      return [{ loop, body, starts }];
    })
    .sort((a, b) => b.body.size - a.body.size);

  const passes = new Map<string, StepPass[]>();
  for (const step of sorted) {
    const own: StepPass[] = [];
    for (const { loop, body, starts } of loops) {
      if (!body.has(step.nodeId)) continue;
      const start = starts.filter((candidate) => candidate.seq <= step.seq).at(-1);
      if (start) own.push({ loopKey: loop.key, pass: start.pass });
    }
    if (own.length > 0) passes.set(step.id, own);
  }
  return passes;
}

export function loopSummaryOf(step: PassStep) {
  if (!Array.isArray(step.output)) return null;
  const count = step.output.length;
  const passes = `${count} ${count === 1 ? "pass" : "passes"}`;
  const input = step.input;
  const batchSize =
    typeof input === "object" && input !== null && !Array.isArray(input) ? input.batchSize : null;
  return typeof batchSize === "number" && batchSize > 1
    ? `${passes}, in batches of ${batchSize}`
    : passes;
}
