import { describe, expect, test } from "bun:test";

import type { GraphEdge, GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";

import { loopSummaryOf, stepPassesOf } from "./loop-passes";

let column = 0;

function node(id: string, type: string): GraphNode {
  return { id, type, key: id, position: { x: column++ * 100, y: 0 }, config: {}, onError: "stop" };
}

function edge(source: string, target: string, sourceHandle = "out"): GraphEdge {
  return { id: `${source}:${sourceHandle}:${target}`, source, sourceHandle, target };
}

function step(nodeId: string, seq: number, output: JsonValue = null, input: JsonValue = null) {
  return { id: `${nodeId}@${seq}`, nodeId, seq, output, input };
}

const graph: WorkflowGraph = {
  nodes: [
    node("start", "manual_trigger"),
    node("outer", "loop"),
    node("first", "set"),
    node("inner", "loop"),
    node("cell", "set"),
    node("after", "set"),
  ],
  edges: [
    edge("start", "outer"),
    edge("outer", "first", "each"),
    edge("first", "inner"),
    edge("inner", "cell", "each"),
    edge("outer", "after", "done"),
  ],
};

describe("stepPassesOf", () => {
  test("numbers the passes of a loop and of a loop nested in it", () => {
    const passes = stepPassesOf(graph, [
      step("start", 0),
      step("outer", 1, [null, null]),
      step("first", 2),
      step("inner", 3, [1, 2]),
      step("cell", 4),
      step("cell", 5),
      step("first", 6),
      step("inner", 7, [1]),
      step("cell", 8),
      step("after", 9),
    ]);
    expect(passes.get("start@0")).toBeUndefined();
    expect(passes.get("after@9")).toBeUndefined();
    expect(passes.get("first@2")).toEqual([{ loopKey: "outer", pass: 0 }]);
    expect(passes.get("cell@5")).toEqual([
      { loopKey: "outer", pass: 0 },
      { loopKey: "inner", pass: 1 },
    ]);
    expect(passes.get("inner@7")).toEqual([{ loopKey: "outer", pass: 1 }]);
    expect(passes.get("cell@8")).toEqual([
      { loopKey: "outer", pass: 1 },
      { loopKey: "inner", pass: 0 },
    ]);
  });

  test("starts again from the first pass when a nested loop did not finish", () => {
    const passes = stepPassesOf(graph, [
      step("first", 2),
      step("inner", 3, [1, 2]),
      step("cell", 4),
      step("cell", 5),
      step("first", 6),
      step("cell", 8),
    ]);
    expect(passes.get("cell@8")).toEqual([
      { loopKey: "outer", pass: 1 },
      { loopKey: "inner", pass: 0 },
    ]);
  });
});

describe("loopSummaryOf", () => {
  test("counts passes and names the batch size", () => {
    expect(loopSummaryOf(step("outer", 1, [1, 2, 3], { items: [1, 2, 3] }))).toBe("3 passes");
    expect(loopSummaryOf(step("outer", 1, [1], { items: [1, 2], batchSize: 2 }))).toBe(
      "1 pass, in batches of 2",
    );
    expect(loopSummaryOf(step("outer", 1, { error: "x" }))).toBeNull();
  });
});
