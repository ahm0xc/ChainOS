import { describe, expect, test } from "bun:test";

import { nodeDefinitions } from "@repo/engine/registry";

import { nodeTypeGuide, nodeTypeGuideFor, pluginNodeIndex, pluginNodeTypes } from "./node-guide";

const bot = { id: "bot_1", name: "Team bot", plugin: "discord", type: "bot" };

describe("node type guide", () => {
  test("the full list holds only the nodes of installed plugins", () => {
    const types = nodeTypeGuide([]).map((node) => node.type);
    expect(types).toContain("http_request");
    expect(types).not.toContain("discord.send_message");
    expect(nodeTypeGuide([bot]).map((node) => node.type)).toContain("discord.send_message");
  });

  test("a node type can be looked up before its plugin is installed", () => {
    const [node] = nodeTypeGuideFor(["discord.send_message", "discord.send_message"], []);
    expect(node?.requiresPlugin).toEqual({
      plugin: "discord",
      type: "bot",
      label: "Discord bot",
      installed: [],
    });
    expect(node?.fields.map((field) => field.name)).toContain("channelId");
    const [connected] = nodeTypeGuideFor(["discord.send_message"], [bot]);
    expect(connected?.requiresPlugin?.installed).toEqual([{ id: "bot_1", name: "Team bot" }]);
    expect(() => nodeTypeGuideFor(["discord.nope"], [])).toThrow("is not a node type");
  });

  test("a plugin lists its node types whether or not it is installed", () => {
    const listed = pluginNodeTypes("discord", []);
    const expected = nodeDefinitions.filter((definition) => definition.plugin.id === "discord");
    expect(listed.nodeTypes.map((node) => node.type)).toEqual(expected.map((node) => node.type));
    expect(listed.nodeTypes.every((node) => node.requiresPlugin?.installed.length === 0)).toBe(
      true,
    );
    expect(pluginNodeTypes("core", []).nodeTypes.map((node) => node.type)).toContain("set");
    expect(() => pluginNodeTypes("http-credentials", [])).toThrow("is not a plugin with nodes");
    expect(() => pluginNodeTypes("nope", [])).toThrow("is not a plugin with nodes");
  });

  test("the plugin index covers every node type and marks what is installed", () => {
    const index = pluginNodeIndex([bot]);
    const total = index.reduce((sum, plugin) => sum + plugin.nodeTypeCount, 0);
    expect(total).toBe(nodeDefinitions.length);
    expect(index.find((plugin) => plugin.plugin === "discord")?.isInstalled).toBe(true);
    expect(index.find((plugin) => plugin.plugin === "slack")?.isInstalled).toBe(false);
    expect(index.find((plugin) => plugin.plugin === "core")?.isInstalled).toBe(true);
  });
});
