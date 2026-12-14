import { describe, expect, test } from "bun:test";

import { applyOperations, configIssues, missingPluginIssues } from "./graph-edit";

const empty = { nodes: [], edges: [] };

describe("applyOperations", () => {
  test("adds nodes with generated keys, defaults and connections", () => {
    const { graph } = applyOperations(empty, [
      { op: "add_node", type: "manual_trigger" },
      {
        op: "add_node",
        type: "http_request",
        config: { url: "https://example.com" },
        after: { node: "manual_1" },
      },
      {
        op: "add_node",
        type: "if",
        config: { condition: "{{ nodes.http_1.status === 200 }}" },
        after: { node: "http_1" },
      },
      { op: "add_node", type: "set", after: { node: "if_1", handle: "true" } },
    ]);
    expect(graph.nodes.map((node) => node.key)).toEqual(["manual_1", "http_1", "if_1", "set_1"]);
    expect(graph.nodes[1]?.config.method).toBe("GET");
    expect(graph.nodes[1]?.position.x).toBeGreaterThan(graph.nodes[0]!.position.x);
    expect(graph.edges.map((edge) => edge.sourceHandle)).toEqual(["out", "out", "true"]);
  });

  test("renaming a key rewrites expressions that read it", () => {
    const start = applyOperations(empty, [
      { op: "add_node", type: "manual_trigger" },
      { op: "add_node", type: "http_request", after: { node: "manual_1" } },
      {
        op: "add_node",
        type: "set",
        config: { mode: "json", json: "{{ nodes.http_1.body }}" },
        after: { node: "http_1" },
      },
    ]).graph;
    const { graph } = applyOperations(start, [
      { op: "update_node", node: "http_1", key: "fetch_user" },
    ]);
    expect(graph.nodes[2]?.config.json).toBe("{{ nodes.fetch_user.body }}");
  });

  test("rejects cycles, trigger targets, unknown outputs and bad config, saving nothing", () => {
    const start = applyOperations(empty, [
      { op: "add_node", type: "manual_trigger" },
      { op: "add_node", type: "set", after: { node: "manual_1" } },
      { op: "add_node", type: "code", after: { node: "set_1" } },
    ]).graph;
    expect(() => applyOperations(start, [{ op: "connect", from: "code_1", to: "set_1" }])).toThrow(
      /cycle/,
    );
    expect(() =>
      applyOperations(start, [{ op: "connect", from: "set_1", to: "manual_1" }]),
    ).toThrow(/trigger/);
    expect(() =>
      applyOperations(start, [{ op: "connect", from: "set_1", handle: "true", to: "code_1" }]),
    ).toThrow(/no output named true/);
    expect(() =>
      applyOperations(start, [{ op: "update_node", node: "set_1", config: { mode: "nope" } }]),
    ).toThrow(/Operation 1/);
    expect(start.edges).toHaveLength(2);
  });

  test("removing a node removes its connections, and switch cases drive outputs", () => {
    const start = applyOperations(empty, [
      { op: "add_node", type: "manual_trigger" },
      {
        op: "add_node",
        type: "switch",
        config: { value: "{{ trigger.kind }}", cases: [{ id: "a", value: "a" }] },
        after: { node: "manual_1" },
      },
      { op: "add_node", type: "set", after: { node: "switch_1", handle: "a" } },
    ]).graph;
    const updated = applyOperations(start, [
      { op: "update_node", node: "switch_1", config: { cases: [{ id: "b", value: "b" }] } },
    ]);
    expect(updated.graph.edges).toHaveLength(1);
    expect(updated.changes[0]).toMatch(/removed 1 connection/);
    const removed = applyOperations(start, [{ op: "remove_node", node: "switch_1" }]);
    expect(removed.graph.edges).toHaveLength(0);
    expect(configIssues(removed.graph)).toEqual([]);
  });

  test("plugin nodes need the plugin to be installed in the project", () => {
    const operations = [
      { op: "add_node" as const, type: "manual_trigger" },
      { op: "add_node" as const, type: "discord.send_message", after: { node: "manual_1" } },
    ];
    expect(() => applyOperations(empty, operations, [])).toThrow(
      "discord.send_message needs a Discord bot plugin, which is not installed in this project.",
    );
    const webhook = [{ plugin: "discord", type: "webhook" }];
    const bot = [{ plugin: "discord", type: "bot" }];
    expect(() => applyOperations(empty, operations, webhook)).toThrow("needs a Discord bot plugin");
    const { graph } = applyOperations(empty, operations, bot);
    expect(graph.nodes.map((node) => node.type)).toEqual([
      "manual_trigger",
      "discord.send_message",
    ]);
    expect(missingPluginIssues(graph, webhook)).toHaveLength(1);
    expect(missingPluginIssues(graph, bot)).toEqual([]);
  });
});
