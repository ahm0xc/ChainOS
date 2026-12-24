import { expect, test } from "bun:test";

import type { WorkflowGraph } from "@repo/engine/graph";
import { nodeKeyPattern } from "@repo/engine/graph";
import { outputHandlesOf } from "@repo/engine/registry";
import { hasCycle } from "@repo/engine/validate";
import * as fc from "fast-check";

import { applyOperations } from "./graph-edit";
import type { GraphOperation } from "./graph-edit";

const keys = ["a", "b", "c", "d", "e", "f"];
const anyKey = fc.constantFrom(...keys);
const handle = fc.constantFrom("out", "true", "false", "each", "done", undefined);
const coordinate = fc.oneof(
  fc.integer({ min: -1000, max: 1000 }),
  fc.constantFrom(1e15, 1e17, 1e20, 1e300, Number.MAX_VALUE, -1e300),
);
const position = fc.option(fc.record({ x: coordinate, y: coordinate }), { nil: undefined });

const operation: fc.Arbitrary<GraphOperation> = fc.oneof(
  fc.record({
    op: fc.constant("add_node" as const),
    type: fc.constantFrom("manual_trigger", "set", "if", "loop", "code", "http_request"),
    key: fc.option(anyKey, { nil: undefined }),
    position,
    after: fc.option(fc.record({ node: anyKey, handle }), { nil: undefined }),
  }),
  fc.record({ op: fc.constant("connect" as const), from: anyKey, handle, to: anyKey }),
  fc.record({ op: fc.constant("disconnect" as const), from: anyKey, handle, to: anyKey }),
  fc.record({ op: fc.constant("remove_node" as const), node: anyKey }),
  fc.record({ op: fc.constant("update_node" as const), node: anyKey, key: anyKey, position }),
  fc.record({ op: fc.constant("tidy" as const) }),
  fc.record({
    op: fc.constant("add_note" as const),
    text: fc.string(),
    near: fc.option(anyKey, { nil: undefined }),
  }),
);

function edited(graph: WorkflowGraph, item: GraphOperation) {
  try {
    return applyOperations(graph, [item]).graph;
  } catch (error) {
    expect((error as Error).message).toEndWith("No changes were saved.");
    return graph;
  }
}

function expectValid(graph: WorkflowGraph) {
  const ids = graph.nodes.map((node) => node.id);
  const nodeKeys = graph.nodes.map((node) => node.key);
  const edges = graph.edges.map((edge) => edge.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(nodeKeys).size).toBe(nodeKeys.length);
  expect(new Set(edges).size).toBe(edges.length);
  expect(hasCycle(graph)).toBe(false);
  for (const key of nodeKeys) expect(key).toMatch(nodeKeyPattern);
  for (const edge of graph.edges) {
    const source = graph.nodes.find((node) => node.id === edge.source)!;
    expect(ids).toContain(edge.target);
    const handles = outputHandlesOf(source.type, source.config).map((item) => item.id);
    expect(handles).toContain(edge.sourceHandle);
  }
}

test("any edits leave a valid workflow, or change nothing and say why", () => {
  fc.assert(
    fc.property(fc.array(operation, { maxLength: 40 }), (operations) => {
      let graph: WorkflowGraph = { nodes: [], edges: [] };
      for (const item of operations) {
        graph = edited(graph, item);
        expectValid(graph);
      }
    }),
    { numRuns: 400 },
  );
});

test("the workflow that is edited is never changed in place", () => {
  fc.assert(
    fc.property(fc.array(operation, { maxLength: 15 }), operation, (setup, last) => {
      let graph: WorkflowGraph = { nodes: [], edges: [] };
      for (const item of setup) graph = edited(graph, item);
      const before = structuredClone(graph);
      edited(graph, last);
      expect(graph).toEqual(before);
    }),
    { numRuns: 200 },
  );
});

test("nodes added after the same node never share a place", () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -1e6, max: 1e6 }),
      fc.integer({ min: 1, max: 30 }),
      (y, amount) => {
        const { graph } = applyOperations({ nodes: [], edges: [] }, [
          { op: "add_node", type: "manual_trigger", key: "start", position: { x: 0, y } },
          ...Array.from({ length: amount }, () => ({
            op: "add_node" as const,
            type: "set" as const,
            after: { node: "start" },
          })),
        ]);
        const places = graph.nodes.map((node) => `${node.position.x},${node.position.y}`);
        expect(new Set(places).size).toBe(places.length);
      },
    ),
  );
});

test("adding nodes after one placed at any distance always finishes", () => {
  fc.assert(
    fc.property(coordinate, coordinate, fc.integer({ min: 2, max: 10 }), (x, y, amount) => {
      const { graph } = applyOperations({ nodes: [], edges: [] }, [
        { op: "add_node", type: "manual_trigger", key: "start", position: { x, y } },
        ...Array.from({ length: amount }, () => ({
          op: "add_node" as const,
          type: "set" as const,
          after: { node: "start" },
        })),
      ]);
      expect(graph.nodes).toHaveLength(amount + 1);
    }),
  );
});
