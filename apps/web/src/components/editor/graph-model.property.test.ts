import { expect, test } from "bun:test";

import type { WorkflowGraph } from "@repo/engine/graph";
import * as fc from "fast-check";

import { toAnnotationNodes, toFlowEdges, toFlowNodes, toGraph } from "./graph-model";

const id = fc.stringMatching(/^[a-z0-9]{8}$/);
const position = fc.record({ x: fc.integer(), y: fc.integer() });
const size = fc.record({
  width: fc.integer({ min: 40, max: 20_000 }),
  height: fc.integer({ min: 40, max: 20_000 }),
});
const color = fc.constantFrom("gray", "amber", "green");
const frame = { id, position, size, color };

const graph = fc.record({
  nodes: fc.array(
    fc.record({
      id,
      type: fc.constantFrom("manual_trigger", "set", "code"),
      key: fc.stringMatching(/^[a-z_]{1,8}$/),
      position,
      config: fc.dictionary(fc.string(), fc.jsonValue()),
      onError: fc.constantFrom("stop", "continue"),
    }),
  ),
  edges: fc.array(
    fc.record({ id, source: id, sourceHandle: fc.constantFrom("out", "true"), target: id }),
  ),
  annotations: fc.array(
    fc.oneof(
      fc.record({ ...frame, kind: fc.constant("note"), text: fc.string() }),
      fc.record({ ...frame, kind: fc.constant("section"), title: fc.string() }),
      fc.record({ ...frame, kind: fc.constant("video"), url: fc.webUrl() }),
    ),
    { minLength: 1 },
  ),
}) as fc.Arbitrary<WorkflowGraph>;

test("a workflow is unchanged by being shown on the canvas and read back", () => {
  fc.assert(
    fc.property(graph, (original) => {
      const shown = toGraph(
        toFlowNodes(original),
        toFlowEdges(original),
        toAnnotationNodes(original),
      );
      expect(shown).toEqual(original);
    }),
  );
});
