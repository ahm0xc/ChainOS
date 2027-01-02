import { beforeAll, expect, test } from "bun:test";

import "~/lib/runner/test-database";

const { maxToolResultChars } = await import("~/lib/assistant/config");
const { callTool, toolNamed } = await import("~/lib/assistant/tools");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { mcpScopes } = await import("~/lib/mcp/scopes");
const plugins = await import("~/lib/plugins/service");

type Args = Record<string, unknown>;

type Result = {
  id: string;
  slug: string;
  revision: number;
  version: number;
  editorUrl: string;
  project: { id: string };
  graph: { nodes: { type: string }[] };
  issues: { message: string }[];
  changes: string[];
  needsSetup: {
    plugins: {
      plugin: string;
      type: string;
      label: string;
      nodes: string[];
      installed: { id: string; name: string }[];
      connectsInApp: boolean;
    }[];
    secrets: string[];
    setupUrl?: string;
  };
  nodeTypes: {
    type: string;
    requiresPlugin: { installed: unknown[] };
    configSchema: { properties: Record<string, unknown> };
  }[];
  expressions: string;
  builtIn: { type: string }[];
  installedPlugins: unknown[];
  hint: string;
};

const userId = uuidv7();
const context = {
  userId,
  clientId: "unconnected-plugins",
  scopes: new Set(mcpScopes),
  logActivity: () => Promise.resolve(false),
};
let project = "";

async function call(name: string, args: Args) {
  const tool = toolNamed(name);
  if (!tool) throw new Error(`No tool named ${name}.`);
  const result = await callTool(context, tool, JSON.stringify(args));
  return { ...result, size: result.content.length };
}

async function ok(name: string, args: Args): Promise<Result> {
  const result = await call(name, args);
  if (!result.ok) throw new Error(result.content);
  expect(result.size).toBeLessThanOrEqual(maxToolResultChars);
  return JSON.parse(result.content) as Result;
}

const discordMessage = {
  op: "add_node",
  type: "discord.send_message",
  after: { node: "manual_1" },
  config: { channelId: "123", content: "A new order arrived" },
};

beforeAll(async () => {
  await applyMigrations();
  await db
    .insert(schema.user)
    .values({ id: userId, name: "Test", email: "unconnected-plugins@example.com" });
  const created = await ok("create_project", { name: "Unconnected plugins" });
  project = String(created.slug);
});

test("the nodes of a plugin that is not installed can be looked up", async () => {
  const listed = await ok("list_node_types", { project, plugin: "discord" });
  expect(listed.nodeTypes.map((node) => node.type)).toContain("discord.send_message");
  const detail = await ok("list_node_types", { project, types: ["discord.send_message"] });
  expect(detail.nodeTypes[0]?.requiresPlugin.installed).toEqual([]);
  expect(detail.nodeTypes[0]?.configSchema.properties.channelId).toBeDefined();
  for (const plugin of ["slack", "stripe", "hubspot", "github"]) {
    await ok("list_node_types", { project, plugin });
  }
  const core = await ok("list_node_types", { project, plugin: "core" });
  expect(core.nodeTypes.map((node) => node.type)).toContain("http_request");
  const overview = await ok("list_node_types", { project });
  expect(overview.expressions.length).toBeGreaterThan(1000);
  expect(overview.builtIn.map((node) => node.type)).toContain("http_request");
  expect(overview.installedPlugins).toEqual([]);
  const found = await ok("search_node_types", { project, query: "send a discord message" });
  expect(found.nodeTypes[0]?.type).toBe("discord.send_message");
  const widest = await ok("search_node_types", { project, query: "message", limit: 25 });
  expect(widest.nodeTypes).toHaveLength(25);
  const nothing = await ok("search_node_types", { project, query: "zzzzqqq" });
  expect(nothing.hint).toContain("Nothing matched");
});

test("a workflow is built whole and waits for its plugin until the user connects it", async () => {
  const created = await ok("create_workflow", {
    project,
    name: "Order alerts",
    operations: [{ op: "add_node", type: "manual_trigger" }, discordMessage],
  });
  expect(created.graph.nodes.map((node) => node.type)).toEqual([
    "manual_trigger",
    "discord.send_message",
  ]);
  expect(created.issues.map((issue) => issue.message)).toEqual([
    "discord_1: Choose a Discord bot plugin.",
  ]);
  expect(created.needsSetup).toEqual({
    plugins: [
      {
        plugin: "discord",
        type: "bot",
        label: "Discord bot",
        nodes: ["discord_1"],
        installed: [],
        connectsInApp: false,
      },
    ],
    secrets: [],
    setupUrl: `${created.editorUrl}?setup=true`,
  });

  const publish = await call("publish_workflow", { workflowId: created.id });
  expect(publish.ok).toBe(false);
  expect(publish.content).toContain("Choose a Discord bot plugin");

  const invented = await call("edit_workflow", {
    workflowId: created.id,
    operations: [{ op: "update_node", node: "discord_1", config: { plugin: "made-up-id" } }],
  });
  expect(invented.ok).toBe(false);
  expect(invented.content).toContain("plugin must be left empty");

  const installed = await plugins.createPlugin(userId, {
    projectId: created.project.id,
    plugin: "discord",
    type: "bot",
    name: "Team bot",
    values: { token: "not-a-real-token" },
  });
  const waiting = await ok("validate_workflow", { workflowId: created.id });
  expect(waiting.needsSetup.plugins[0]?.installed).toEqual([
    { id: installed.id, name: "Team bot" },
  ]);

  const connected = await ok("edit_workflow", {
    workflowId: created.id,
    operations: [{ op: "update_node", node: "discord_1", config: { plugin: installed.id } }],
  });
  expect(connected.issues).toEqual([]);
  expect(connected.needsSetup).toEqual({ plugins: [], secrets: [] });

  const added = await ok("edit_workflow", {
    workflowId: created.id,
    operations: [{ ...discordMessage, after: { node: "discord_1" } }],
  });
  expect(added.changes[0]).toContain("using the installed plugin Team bot");
  expect(added.needsSetup.plugins).toEqual([]);
  const published = await ok("publish_workflow", { workflowId: created.id });
  expect(published.version).toBe(1);
});

test("a whole graph can be written with nodes that wait for a plugin", async () => {
  const created = await ok("create_workflow", { project, name: "Slack digest" });
  const graph = {
    nodes: [
      { id: "a", type: "manual_trigger", key: "manual_1", position: { x: 0, y: 0 }, config: {} },
      {
        id: "b",
        type: "slack.send_message",
        key: "slack_1",
        position: { x: 280, y: 0 },
        config: { plugin: "" },
      },
    ],
    edges: [{ id: "e", source: "a", sourceHandle: "out", target: "b" }],
  };
  const replaced = await call("replace_workflow_graph", {
    workflowId: created.id,
    revision: created.revision,
    graph,
  });
  if (!replaced.ok) throw new Error(replaced.content);
  const saved = JSON.parse(replaced.content) as Result;
  expect(saved.needsSetup.plugins.map((item) => item.nodes)).toEqual([["slack_1"]]);
  const bogus = await call("replace_workflow_graph", {
    workflowId: created.id,
    revision: created.revision,
    graph: {
      ...graph,
      nodes: graph.nodes.map((node) =>
        node.id === "b" ? { ...node, config: { ...node.config, plugin: "made-up" } } : node,
      ),
    },
  });
  expect(bogus.ok).toBe(false);
  expect(bogus.content).toContain("plugin must be left empty");
});
