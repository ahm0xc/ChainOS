import { describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue } from "@repo/engine/graph";

import { graphWithInstallsOf } from "./project-installs";
import { setupTasksOf } from "./setup-tasks";

function node(id: string, type: string, config: Record<string, JsonValue>): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

const source = [
  { id: "cred_a", plugin: "http-credentials", type: "bearer", name: "Acme token" },
  { id: "cred_b", plugin: "http-credentials", type: "basic", name: "Legacy login" },
  { id: "bot_a", plugin: "discord", type: "bot", name: "Bot" },
];

describe("a workflow that moves to another project", () => {
  const graph = {
    nodes: [
      node("1", "http_request", { url: "https://api.acme.test", credential: "cred_a" }),
      node("2", "http_request", { url: "https://old.acme.test", credential: "cred_b" }),
      node("3", "http_request", { url: "https://x.acme.test", credential: "cred_deleted" }),
      node("4", "http_request", { url: "https://example.com", credential: "" }),
      node("5", "discord.send_message", { plugin: "bot_a", channelId: "1", content: "hi" }),
    ],
    edges: [],
  };

  test("a credential the new project lacks is never turned into no authentication", () => {
    const target = [
      { id: "cred_z", plugin: "http-credentials", type: "bearer", name: "Acme token" },
    ];
    const moved = graphWithInstallsOf(graph, source, target);
    expect(moved.changed).toBe(true);
    expect(moved.graph.nodes.map((item) => item.config.credential ?? item.config.plugin)).toEqual([
      "cred_z",
      "$slot:http-credentials:basic:1",
      "cred_deleted",
      "",
      "",
    ]);
    const tasks = setupTasksOf({
      graph: moved.graph,
      installed: target,
      secretNames: [],
    });
    expect(tasks.connections.map((item) => item.id)).toEqual([
      "http-credentials:basic",
      "discord:bot",
    ]);
  });

  test("a placeholder that is still waiting for a credential is kept", () => {
    const waiting = {
      nodes: [
        node("1", "http_request", { url: "https://a.test", credential: "$slot:slack:bot:1" }),
      ],
      edges: [],
    };
    const moved = graphWithInstallsOf(waiting, source, []);
    expect(moved.changed).toBe(false);
    expect(moved.graph.nodes[0]?.config.credential).toBe("$slot:slack:bot:1");
  });
});
