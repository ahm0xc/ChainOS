import { describe, expect, test } from "bun:test";

import type { WorkflowGraph } from "@repo/engine/graph";

import {
  assertSupportedTemplate,
  missingNodeTypesOf,
  unsupportedTemplateMessage,
} from "./compatibility";

const graph: WorkflowGraph = {
  nodes: [
    {
      id: "n1",
      type: "http_request",
      key: "http_1",
      position: { x: 0, y: 0 },
      config: {},
      onError: "stop",
    },
    {
      id: "n2",
      type: "future.unknown_node",
      key: "future_1",
      position: { x: 0, y: 0 },
      config: {},
      onError: "stop",
    },
  ],
  edges: [],
};

describe("missingNodeTypesOf", () => {
  test("names node types this instance does not have", () => {
    expect(missingNodeTypesOf(graph, { nodeTypes: ["http_request", "also.missing"] })).toEqual([
      "also.missing",
      "future.unknown_node",
    ]);
  });

  test("refuses import when a node type is missing", () => {
    expect(() => assertSupportedTemplate(graph, { nodeTypes: ["http_request"] })).toThrow(
      unsupportedTemplateMessage(["future.unknown_node"]),
    );
  });
});
