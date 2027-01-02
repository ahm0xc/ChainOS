import { describe, expect, test } from "bun:test";

import { validateGraph } from "@repo/engine/validate";

import { applyOperations, placeholderIssues } from "./graph-edit";
import { needsSetupOf } from "./needs-setup";

const bot = { id: "bot_1", name: "Team bot", plugin: "discord", type: "bot" };
const otherBot = { id: "bot_2", name: "Other bot", plugin: "discord", type: "bot" };

function sourceOf(installedPlugins: (typeof bot)[], secretNames: string[] = []) {
  return { installedPlugins, secretNames, editorUrl: "https://app.test/p/acme/wf_1" };
}

function built(installed: (typeof bot)[]) {
  return applyOperations(
    { nodes: [], edges: [] },
    [
      { op: "add_node", type: "manual_trigger" },
      {
        op: "add_node",
        type: "discord.send_message",
        after: { node: "manual_1" },
        config: { channelId: "1", content: "{{ secrets.GREETING }}" },
      },
      {
        op: "add_node",
        type: "discord.send_message",
        after: { node: "discord_1" },
        config: { channelId: "2", content: "Done" },
      },
      {
        op: "add_node",
        type: "http_request",
        after: { node: "discord_2" },
        config: { url: "https://api.example.com", credential: "$slot:http-credentials:bearer:1" },
      },
    ],
    installed,
  ).graph;
}

describe("needsSetupOf", () => {
  test("lists the plugins and secrets a freshly built workflow waits for", () => {
    const graph = built([]);
    const setup = needsSetupOf(graph, sourceOf([]));
    expect(setup.plugins).toEqual([
      {
        plugin: "discord",
        type: "bot",
        label: "Discord bot",
        nodes: ["discord_1", "discord_2"],
        installed: [],
        connectsInApp: false,
      },
      {
        plugin: "http-credentials",
        type: "bearer",
        label: "Bearer token",
        nodes: ["http_1"],
        installed: [],
        connectsInApp: false,
      },
    ]);
    expect(setup.secrets).toEqual(["GREETING"]);
    expect(setup.setupUrl).toBe("https://app.test/p/acme/wf_1?setup=true");
    const issues = [...validateGraph(graph), ...placeholderIssues(graph)];
    expect(issues.map((issue) => issue.message)).toEqual([
      "discord_1: Choose a Discord bot plugin.",
      "discord_2: Choose a Discord bot plugin.",
      "http_1: Connect a Bearer token plugin before this runs.",
    ]);
  });

  test("offers the installed plugins that fit when the choice is open", () => {
    const setup = needsSetupOf(built([bot, otherBot]), sourceOf([bot, otherBot], ["GREETING"]));
    expect(setup.plugins[0]?.installed).toEqual([
      { id: "bot_1", name: "Team bot" },
      { id: "bot_2", name: "Other bot" },
    ]);
    expect(setup.secrets).toEqual([]);
  });

  test("is empty once everything is connected", () => {
    const graph = applyOperations(
      { nodes: [], edges: [] },
      [
        { op: "add_node", type: "manual_trigger" },
        { op: "add_node", type: "discord.send_message", after: { node: "manual_1" } },
      ],
      [bot],
    ).graph;
    expect(needsSetupOf(graph, sourceOf([bot]))).toEqual({ plugins: [], secrets: [] });
  });
});
