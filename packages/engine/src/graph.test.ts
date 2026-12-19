import { describe, expect, test } from "bun:test";

import { canonicalGraphJson, workflowGraphSchema } from "./graph.ts";
import type { WorkflowGraph } from "./graph.ts";

const graph: WorkflowGraph = {
  nodes: [
    {
      id: "n1",
      type: "manual_trigger",
      key: "manual_1",
      position: { x: 0, y: 0 },
      config: {},
      onError: "stop",
    },
  ],
  edges: [],
};

const note = {
  id: "a1",
  kind: "note",
  position: { x: 0, y: -200 },
  size: { width: 240, height: 160 },
  color: "amber",
  text: "What this does",
} as const;

describe("annotations", () => {
  test("a graph saved before annotations existed still parses and keeps its hash input", () => {
    expect(workflowGraphSchema.parse(graph)).toEqual(graph);
    expect(canonicalGraphJson({ ...graph, annotations: [] })).toBe(canonicalGraphJson(graph));
    expect(canonicalGraphJson(graph)).not.toContain("annotations");
  });

  test("changing a note changes the hash input", () => {
    const withNote = canonicalGraphJson({ ...graph, annotations: [note] });
    expect(withNote).not.toBe(canonicalGraphJson(graph));
    expect(withNote).not.toBe(
      canonicalGraphJson({ ...graph, annotations: [{ ...note, text: "Changed" }] }),
    );
  });

  test("colour defaults to gray and unknown kinds are rejected", () => {
    const { color: _color, ...bare } = note;
    expect(
      workflowGraphSchema.parse({ ...graph, annotations: [bare] }).annotations?.[0]?.color,
    ).toBe("gray");
    expect(
      workflowGraphSchema.safeParse({ ...graph, annotations: [{ ...note, kind: "image" }] })
        .success,
    ).toBe(false);
  });
});
