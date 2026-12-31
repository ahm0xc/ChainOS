import { describe, expect, test } from "bun:test";

import { applyOperations, configIssues, missingPluginIssues } from "./graph-edit";

const empty = { nodes: [], edges: [] };

describe("applyOperations", () => {
  test("starts new schedule and date nodes in the project's time zone", () => {
    const { graph } = applyOperations(
      empty,
      [
        { op: "add_node", type: "schedule_trigger" },
        { op: "add_node", type: "date_time" },
        { op: "add_node", type: "schedule_trigger", config: { timezone: "Asia/Tokyo" } },
        { op: "add_node", type: "set" },
      ],
      undefined,
      "Asia/Dhaka",
    );
    expect(graph.nodes.map((node) => node.config.timezone ?? null)).toEqual([
      "Asia/Dhaka",
      "Asia/Dhaka",
      "Asia/Tokyo",
      null,
    ]);
    const utc = applyOperations(empty, [{ op: "add_node", type: "schedule_trigger" }]).graph;
    expect(utc.nodes[0]?.config.timezone).toBe("UTC");
  });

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

  test("wires a Merge by input name, one connection per input", () => {
    const start = applyOperations(empty, [
      { op: "add_node", type: "manual_trigger" },
      { op: "add_node", type: "http_request", key: "orders", after: { node: "manual_1" } },
      { op: "add_node", type: "http_request", key: "customers", after: { node: "manual_1" } },
      {
        op: "add_node",
        type: "merge",
        config: {
          mode: "match",
          matchOn: "customerId",
          inputs: [
            { id: "a", name: "orders" },
            { id: "b", name: "customers" },
          ],
        },
        after: { node: "orders" },
      },
      { op: "connect", from: "customers", to: "merge_1", toInput: "customers" },
    ]);
    expect(start.graph.edges.slice(2).map((edge) => edge.targetHandle)).toEqual(["a", "b"]);
    expect(start.changes.at(-1)).toBe("Connected customers.out to the input customers of merge_1.");
    expect(() =>
      applyOperations(start.graph, [
        { op: "connect", from: "manual_1", to: "merge_1", toInput: "orders" },
      ]),
    ).toThrow(/already has a connection from orders/);
    expect(() =>
      applyOperations(start.graph, [{ op: "connect", from: "manual_1", to: "merge_1" }]),
    ).toThrow(/Every input of merge_1 already has a connection/);
    expect(() =>
      applyOperations(start.graph, [
        { op: "connect", from: "manual_1", to: "merge_1", toInput: "refunds" },
      ]),
    ).toThrow(/no input named refunds. Use one of: orders, customers/);
    expect(() =>
      applyOperations(start.graph, [
        { op: "connect", from: "manual_1", to: "orders", toInput: "a" },
      ]),
    ).toThrow(/no named inputs/);

    const repeated = applyOperations(start.graph, [
      { op: "connect", from: "orders", to: "merge_1" },
      { op: "connect", from: "customers", to: "merge_1" },
    ]).graph;
    expect(repeated.edges).toEqual(start.graph.edges);

    const rewired = applyOperations(start.graph, [
      { op: "disconnect", from: "customers", to: "merge_1", toInput: "b" },
      { op: "connect", from: "customers", to: "merge_1" },
    ]).graph;
    expect(rewired.edges.at(-1)?.targetHandle).toBe("b");

    const trimmed = applyOperations(start.graph, [
      {
        op: "update_node",
        node: "merge_1",
        config: {
          inputs: [
            { id: "a", name: "orders" },
            { id: "c", name: "refunds" },
          ],
        },
      },
    ]);
    expect(trimmed.graph.edges).toHaveLength(3);
    expect(trimmed.graph.edges.map((edge) => edge.targetHandle).filter(Boolean)).toEqual(["a"]);
    expect(trimmed.changes[0]).toContain("removed 1 connection(s)");
  });

  test("sets webhook authentication by secret name and refuses a credential written out", () => {
    const { graph } = applyOperations(empty, [
      {
        op: "add_node",
        type: "webhook_trigger",
        config: {
          auth: "hmac",
          hmacSecret: "{{ secrets.SIGNING_SECRET }}",
          hmacHeader: "X-Signature",
          files: "yes",
          respond: "finished",
          ipAllowlist: "203.0.113.7",
        },
      },
    ]);
    expect(graph.nodes[0]?.config).toMatchObject({
      auth: "hmac",
      hmacSecret: "{{ secrets.SIGNING_SECRET }}",
      respond: "finished",
    });
    expect(() =>
      applyOperations(graph, [
        { op: "update_node", node: "webhook_1", config: { hmacSecret: "whsec_live_123" } },
      ]),
    ).toThrow(/project secret/);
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

  test("retries on nodes that may act start on refused requests only", () => {
    const retry = { maxTries: 3, waitMs: 1000, backoff: "exponential", jitter: true } as const;
    const { graph } = applyOperations(empty, [
      { op: "add_node", type: "manual_trigger" },
      { op: "add_node", type: "http_request", config: { method: "POST" }, retry },
      { op: "add_node", type: "http_request", retry },
      { op: "add_node", type: "slack.send_webhook_message", retry },
      { op: "add_node", type: "set", retry },
      { op: "add_node", type: "set", key: "chosen", retry: { ...retry, on: "any" } },
    ]);
    expect(graph.nodes.slice(1).map((node) => node.retry?.on)).toEqual([
      "rejected",
      "transient",
      "rejected",
      "transient",
      "any",
    ]);
  });

  test("changing retries keeps the mode a node already has", () => {
    const retry = { maxTries: 3, waitMs: 1000, backoff: "exponential", jitter: true } as const;
    const start = applyOperations(empty, [
      { op: "add_node", type: "http_request", retry: { ...retry, on: "transient" } },
      { op: "add_node", type: "http_request", key: "fresh" },
    ]).graph;
    const { graph } = applyOperations(start, [
      {
        op: "update_node",
        node: "http_1",
        config: { method: "POST" },
        retry: { ...retry, maxTries: 5 },
      },
      {
        op: "update_node",
        node: "fresh",
        config: { method: "POST" },
        retry: { ...retry, maxTries: 5 },
      },
    ]);
    expect(graph.nodes.map((node) => [node.retry?.maxTries, node.retry?.on])).toEqual([
      [5, "transient"],
      [5, "rejected"],
    ]);
  });
});

describe("notes and sections", () => {
  const built = applyOperations(empty, [
    { op: "add_node", type: "manual_trigger" },
    { op: "add_node", type: "http_request", after: { node: "manual_1" } },
    { op: "add_node", type: "set", after: { node: "http_1" } },
  ]).graph;

  test("a section is drawn around the nodes it names", () => {
    const { graph } = applyOperations(built, [
      { op: "add_section", title: "Fetching", nodes: ["manual_1", "http_1"] },
    ]);
    const section = graph.annotations?.[0];
    expect(section).toMatchObject({ kind: "section", title: "Fetching", color: "gray" });
    const [first, second, third] = graph.nodes;
    expect(section!.position.x).toBeLessThan(first!.position.x);
    expect(section!.position.y).toBeLessThan(first!.position.y);
    expect(section!.position.x + section!.size.width).toBeGreaterThan(second!.position.x + 224);
    expect(section!.position.x + section!.size.width).toBeLessThan(third!.position.x);
  });

  test("a section is found by title, refitted and removed without touching nodes", () => {
    const added = applyOperations(built, [
      { op: "add_section", title: "Fetching", nodes: ["manual_1"] },
    ]).graph;
    const width = added.annotations![0]!.size.width;
    const refit = applyOperations(added, [
      { op: "update_section", section: "Fetching", color: "blue", nodes: ["manual_1", "set_1"] },
    ]).graph;
    expect(refit.annotations![0]).toMatchObject({ color: "blue" });
    expect(refit.annotations![0]!.size.width).toBeGreaterThan(width);
    const removed = applyOperations(refit, [{ op: "remove_section", section: "Fetching" }]).graph;
    expect(removed.annotations).toEqual([]);
    expect(removed.nodes).toHaveLength(3);
  });

  test("a note is placed above the node it is near and can be edited by id", () => {
    const added = applyOperations(built, [
      { op: "add_note", text: "Calls the API.", near: "http_1" },
    ]).graph;
    const note = added.annotations![0]!;
    const http = added.nodes[1]!;
    expect(note).toMatchObject({ kind: "note", text: "Calls the API.", color: "amber" });
    expect(note.position.x).toBe(http.position.x);
    expect(note.position.y + note.size.height).toBeLessThan(http.position.y);
    const updated = applyOperations(added, [
      { op: "update_note", note: note.id, text: "Changed." },
    ]).graph;
    expect(updated.annotations![0]).toMatchObject({ id: note.id, text: "Changed." });
    expect(
      applyOperations(updated, [{ op: "remove_note", note: note.id }]).graph.annotations,
    ).toEqual([]);
  });

  test("unknown notes and ambiguous section titles are rejected", () => {
    expect(() => applyOperations(built, [{ op: "remove_note", note: "missing" }])).toThrow(
      "There is no note with the id missing.",
    );
    const twice = applyOperations(built, [
      { op: "add_section", title: "Same" },
      { op: "add_section", title: "Same" },
    ]).graph;
    expect(() => applyOperations(twice, [{ op: "remove_section", section: "Same" }])).toThrow(
      "More than one section is titled Same.",
    );
  });
});

describe("tidy", () => {
  test("separates sections an agent drew around nodes on neighbouring rows", () => {
    const { graph } = applyOperations(empty, [
      { op: "add_node", type: "manual_trigger" },
      { op: "add_node", type: "if", after: { node: "manual_1" } },
      { op: "add_node", type: "set", after: { node: "if_1", handle: "true" } },
      { op: "add_node", type: "wait", after: { node: "if_1", handle: "false" } },
      { op: "add_section", title: "Yes", nodes: ["set_1"] },
      { op: "add_section", title: "No", nodes: ["wait_1"] },
      { op: "tidy" },
    ]);
    const [yes, no] = graph.annotations!;
    const bottom = Math.min(yes!.position.y + yes!.size.height, no!.position.y + no!.size.height);
    const top = Math.max(yes!.position.y, no!.position.y);
    expect(bottom).toBeLessThanOrEqual(top);
  });
});
