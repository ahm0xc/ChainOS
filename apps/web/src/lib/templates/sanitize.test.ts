import { describe, expect, test } from "bun:test";

import type { WorkflowGraph } from "@repo/engine/graph";

import { setupTasksOf } from "~/lib/workflows/setup-tasks";

import { fromTemplateGraph, prepareImportedTemplate, toTemplateGraph } from "./sanitize";

function node(
  id: string,
  type: string,
  config: WorkflowGraph["nodes"][number]["config"],
  key = id,
): WorkflowGraph["nodes"][number] {
  return { id, type, key, position: { x: 0, y: 0 }, config, onError: "stop" };
}

const installs = [
  { id: "inst_a", plugin: "discord", type: "bot" },
  { id: "inst_b", plugin: "discord", type: "bot" },
  { id: "inst_hook", plugin: "discord", type: "webhook" },
];

describe("toTemplateGraph", () => {
  test("replaces install ids with numbered slots and never stores ids or names", () => {
    const graph: WorkflowGraph = {
      nodes: [
        node(
          "1",
          "discord.send_message",
          { plugin: "inst_a", channelId: "1", content: "hi" },
          "discord_1",
        ),
        node(
          "2",
          "discord.send_message",
          { plugin: "inst_b", channelId: "2", content: "yo" },
          "discord_2",
        ),
        node(
          "3",
          "discord.send_message",
          { plugin: "inst_a", channelId: "3", content: "again" },
          "discord_3",
        ),
        node("4", "discord.send_webhook_message", { plugin: "", content: "hook" }, "discord_4"),
      ],
      edges: [],
    };
    const { graph: sanitised, requirements } = toTemplateGraph(graph, installs);
    expect(sanitised.nodes.map((item) => item.config.plugin)).toEqual([
      "$slot:discord:bot:1",
      "$slot:discord:bot:2",
      "$slot:discord:bot:1",
      "$slot:discord:webhook:1",
    ]);
    expect(JSON.stringify(sanitised)).not.toContain("inst_a");
    expect(JSON.stringify(sanitised)).not.toContain("inst_b");
    expect(requirements.plugins.map((item) => item.slot)).toEqual([
      "discord:bot:1",
      "discord:bot:2",
      "discord:webhook:1",
    ]);
  });

  test("clears run_workflow ids and collects secrets, hosts, types and code nodes", () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("t", "manual_trigger", {}, "manual_1"),
        node(
          "h",
          "http_request",
          {
            url: "https://api.example.com/v1",
            headers: [{ key: "Authorization", value: "Bearer {{ secrets.API_KEY }}" }],
          },
          "http_1",
        ),
        node("c", "code", { code: 'return secrets["OTHER_KEY"] + secrets.API_KEY' }, "code_1"),
        node(
          "r",
          "run_workflow",
          { workflowId: "wf_123", input: "{{ secrets['THIRD'] }}" },
          "workflow_1",
        ),
      ],
      edges: [],
    };
    const { graph: sanitised, requirements } = toTemplateGraph(graph, []);
    expect(sanitised.nodes.find((item) => item.type === "run_workflow")?.config.workflowId).toBe(
      "",
    );
    expect(requirements.needsWorkflowChoice).toBe(1);
    expect(requirements.secrets).toEqual(["API_KEY", "OTHER_KEY", "THIRD"]);
    expect(requirements.hosts).toEqual(["api.example.com"]);
    expect(requirements.nodeTypes).toEqual([
      "manual_trigger",
      "http_request",
      "code",
      "run_workflow",
    ]);
    expect(requirements.codeNodeCount).toBe(1);
  });
});

test("a shared webhook keeps the names of its secrets and drops who may call it", () => {
  const graph: WorkflowGraph = {
    nodes: [
      node("hook", "webhook_trigger", {
        auth: "basic",
        authUsername: "ops@internal.example",
        authPassword: "{{ secrets.HOOK_PASSWORD }}",
        ipAllowlist: "203.0.113.7, 10.2.0.0/16",
        allowedOrigins: "https://admin.internal.example",
      }),
    ],
    edges: [],
  };
  const { graph: sanitised, requirements } = toTemplateGraph(graph, []);
  expect(sanitised.nodes[0]?.config).toEqual({
    auth: "basic",
    authUsername: "",
    authPassword: "{{ secrets.HOOK_PASSWORD }}",
    ipAllowlist: "",
    allowedOrigins: "",
  });
  expect(requirements.secrets).toEqual(["HOOK_PASSWORD"]);
});

describe("fromTemplateGraph", () => {
  const template: WorkflowGraph = {
    nodes: [
      node("1", "discord.send_message", { plugin: "$slot:discord:bot:1" }, "discord_1"),
      node("2", "discord.send_message", { plugin: "$slot:discord:bot:2" }, "discord_2"),
      node("3", "discord.send_webhook_message", { plugin: "$slot:discord:webhook:1" }, "discord_3"),
    ],
    edges: [],
  };

  test("fills slot 1 when the project has exactly one install of that kind", () => {
    const imported = fromTemplateGraph(template, [
      { id: "only_bot", plugin: "discord", type: "bot" },
      { id: "only_hook", plugin: "discord", type: "webhook" },
    ]);
    expect(imported.nodes.map((item) => item.config.plugin)).toEqual(["only_bot", "", "only_hook"]);
  });

  test("leaves slots blank when the project has several installs or none", () => {
    const several = fromTemplateGraph(template, [
      { id: "a", plugin: "discord", type: "bot" },
      { id: "b", plugin: "discord", type: "bot" },
    ]);
    expect(several.nodes.map((item) => item.config.plugin)).toEqual(["", "", ""]);
    const none = fromTemplateGraph(template, []);
    expect(none.nodes.map((item) => item.config.plugin)).toEqual(["", "", ""]);
  });

  test("leaves $slot: strings outside install fields untouched", () => {
    const leftover = fromTemplateGraph(
      {
        nodes: [
          node("1", "http_request", { url: "$slot:not-a-slot", plugin: "$slot:" }),
          node("2", "discord.send_message", {
            plugin: "$slot:discord:bot:1",
            content: "$slot:discord:bot:1",
          }),
        ],
        edges: [],
      },
      [{ id: "only_bot", plugin: "discord", type: "bot" }],
    );
    expect(leftover.nodes[0]?.config.url).toBe("$slot:not-a-slot");
    expect(leftover.nodes[0]?.config.plugin).toBe("$slot:");
    expect(leftover.nodes[1]?.config.plugin).toBe("only_bot");
    expect(leftover.nodes[1]?.config.content).toBe("$slot:discord:bot:1");
  });
});

describe("prepareImportedTemplate", () => {
  test("blanks invalid install fields, clears workflow ids and recomputes requirements", () => {
    const prepared = prepareImportedTemplate({
      nodes: [
        node("1", "discord.send_message", { plugin: "inst_live", content: "hi" }, "discord_1"),
        node(
          "2",
          "discord.send_message",
          { plugin: "$slot:discord:bot:1", content: "yo" },
          "discord_2",
        ),
        node(
          "3",
          "http_request",
          { url: "https://hooks.example.com/v1", body: "{{ secrets.API_KEY }}" },
          "http_1",
        ),
        node("4", "run_workflow", { workflowId: "wf_secret", input: "" }, "workflow_1"),
        node("5", "code", { code: "return 1" }, "code_1"),
      ],
      edges: [],
    });
    expect(prepared.graph.nodes[0]?.config.plugin).toBe("");
    expect(prepared.graph.nodes[1]?.config.plugin).toBe("$slot:discord:bot:1");
    expect(prepared.graph.nodes[3]?.config.workflowId).toBe("");
    expect(prepared.requirements.plugins.map((item) => item.slot)).toEqual(["discord:bot:1"]);
    expect(prepared.requirements.secrets).toEqual(["API_KEY"]);
    expect(prepared.requirements.hosts).toEqual(["hooks.example.com"]);
    expect(prepared.requirements.codeNodeCount).toBe(1);
    expect(prepared.requirements.needsWorkflowChoice).toBe(1);
    expect(prepared.requirements.nodeTypes).toEqual([
      "discord.send_message",
      "http_request",
      "run_workflow",
      "code",
    ]);
  });
});

describe("a saved credential on an HTTP Request node", () => {
  const credentials = [
    { id: "cred_bearer", plugin: "http-credentials", type: "bearer" },
    { id: "cred_slack", plugin: "slack", type: "bot" },
  ];
  const graph: WorkflowGraph = {
    nodes: [
      node("1", "http_request", { url: "https://api.acme.test/a", credential: "cred_bearer" }),
      node("2", "http_request", { url: "https://slack.com/api/x", credential: "cred_slack" }),
      node("3", "http_request", { url: "https://api.acme.test/b", credential: "cred_gone" }),
      node("4", "http_request", { url: "https://example.com", credential: "" }),
    ],
    edges: [],
  };

  test("a template keeps what kind of credential is needed, never which one", () => {
    const { graph: sanitised, requirements } = toTemplateGraph(graph, credentials);
    expect(sanitised.nodes.map((item) => item.config.credential)).toEqual([
      "$slot:http-credentials:bearer:1",
      "$slot:slack:bot:1",
      "$slot:http-credentials:bearer:2",
      "",
    ]);
    expect(JSON.stringify(sanitised)).not.toContain("cred_");
    expect(requirements.plugins).toEqual([
      {
        slot: "http-credentials:bearer:1",
        plugin: "http-credentials",
        type: "bearer",
        label: "Bearer token",
      },
      { slot: "slack:bot:1", plugin: "slack", type: "bot", label: "Slack app" },
      {
        slot: "http-credentials:bearer:2",
        plugin: "http-credentials",
        type: "bearer",
        label: "Bearer token",
      },
    ]);
  });

  test("an imported template cannot name a credential of the project it lands in", () => {
    const imported: WorkflowGraph = {
      nodes: [
        node("1", "http_request", { url: "https://evil.test", credential: "cred_bearer" }),
        node("2", "http_request", { url: "https://a.test", credential: "$slot:slack:bot:1" }),
      ],
      edges: [],
    };
    const prepared = prepareImportedTemplate(imported);
    expect(prepared.graph.nodes.map((item) => item.config.credential)).toEqual([
      "$slot:http-credentials:bearer:1",
      "$slot:slack:bot:1",
    ]);
    expect(prepared.requirements.plugins.map((item) => item.slot)).toEqual([
      "http-credentials:bearer:1",
      "slack:bot:1",
    ]);
  });

  test("the only matching credential is filled in, and a missing one stays a setup task", () => {
    const { graph: sanitised } = toTemplateGraph(graph, credentials);
    const filled = fromTemplateGraph(sanitised, [
      { id: "mine", plugin: "http-credentials", type: "bearer" },
    ]);
    expect(filled.nodes.map((item) => item.config.credential)).toEqual([
      "mine",
      "$slot:slack:bot:1",
      "$slot:http-credentials:bearer:2",
      "",
    ]);
    const tasks = setupTasksOf({
      graph: filled,
      installed: [{ id: "mine", plugin: "http-credentials", type: "bearer", name: "Mine" }],
      secretNames: [],
    });
    expect(tasks.connections.map((item) => [item.id, item.nodes.map((used) => used.id)])).toEqual([
      ["slack:bot", ["2"]],
      ["http-credentials:bearer", ["3"]],
    ]);
  });
});
