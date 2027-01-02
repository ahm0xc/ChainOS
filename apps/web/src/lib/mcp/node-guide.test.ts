import { describe, expect, test } from "bun:test";

import { nodeDefinitions } from "@repo/engine/registry";

import {
  nodeTypeGuide,
  nodeTypeGuideFor,
  nodeTypeOverview,
  pluginNodeTypes,
  searchNodeTypes,
} from "./node-guide";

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

  test("the overview is the built-in nodes and the installed plugins", () => {
    const core = nodeDefinitions.filter((definition) => definition.plugin.isCore);
    const bare = nodeTypeOverview([]);
    expect(bare.builtIn.map((node) => node.type)).toEqual(core.map((node) => node.type));
    expect(bare.installedPlugins).toEqual([]);
    const credential = { id: "c", name: "Token", plugin: "http-credentials", type: "bearer" };
    expect(nodeTypeOverview([bot, bot, credential]).installedPlugins).toEqual([
      {
        plugin: "discord",
        name: "Discord",
        nodeTypeCount: pluginNodeTypes("discord", []).nodeTypes.length,
      },
    ]);
  });

  test("search finds nodes across every plugin, installed or not", () => {
    const found = searchNodeTypes("discord send message", []);
    expect(found.nodeTypes[0]?.type).toBe("discord.send_message");
    expect(found.nodeTypes[0]?.requiresPlugin?.installed).toEqual([]);
    expect(found.plugins[0]).toMatchObject({ plugin: "discord", isInstalled: false });
    expect(searchNodeTypes("Discord", [bot]).plugins[0]?.isInstalled).toBe(true);
    expect(searchNodeTypes("slack messages", []).nodeTypes[0]?.plugin).toBe("slack");
    expect(searchNodeTypes("http request", []).nodeTypes[0]?.type).toBe("http_request");
    expect(searchNodeTypes("loop", []).nodeTypes.map((node) => node.type)).toContain("loop");
  });

  test("search is bounded and empty when nothing matches", () => {
    expect(searchNodeTypes("slack", [], 3).nodeTypes).toHaveLength(3);
    expect(searchNodeTypes("slack", []).nodeTypes).toHaveLength(10);
    expect(searchNodeTypes("zzzzqqq", [])).toEqual({ plugins: [], nodeTypes: [] });
    expect(searchNodeTypes("a ! ?", [])).toEqual({ plugins: [], nodeTypes: [] });
  });
});
