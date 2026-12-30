import { describe, expect, test } from "bun:test";

import type { JsonValue } from "@repo/engine/graph";

import { assignMissingPlugins } from "./assign-plugins";
import type { FlowNode } from "./graph-model";

function httpNode(id: string, credential: JsonValue) {
  return {
    id,
    type: "workflow",
    position: { x: 0, y: 0 },
    data: { nodeType: "http_request", key: id, config: { url: "https://a.test", credential } },
  } as unknown as FlowNode;
}

const installed = [
  { id: "old", name: "Old token", plugin: "http-credentials", type: "bearer" },
  { id: "new", name: "New token", plugin: "http-credentials", type: "bearer" },
];
const added = { id: "new", plugin: "http-credentials", type: "bearer" };

function credentialsOf(nodes: FlowNode[]) {
  return nodes.map((node) => node.data.config.credential);
}

describe("a credential added from the editor", () => {
  test("the node that asked for it switches to it, even from a working one", () => {
    const nodes = [httpNode("asked", "old"), httpNode("other", "old"), httpNode("bare", "")];
    expect(credentialsOf(assignMissingPlugins(nodes, installed, added, "asked"))).toEqual([
      "new",
      "old",
      "",
    ]);
  });

  test("without a node asking, only nodes waiting for that kind take it", () => {
    const nodes = [
      httpNode("set", "old"),
      httpNode("waiting", "$slot:http-credentials:bearer:1"),
      httpNode("other-kind", "$slot:slack:bot:1"),
    ];
    expect(credentialsOf(assignMissingPlugins(nodes, installed, added))).toEqual([
      "old",
      "new",
      "$slot:slack:bot:1",
    ]);
  });
});
