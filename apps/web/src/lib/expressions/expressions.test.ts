import { describe, expect, test } from "bun:test";

import { parseCode, parseExpression } from "./analyze";
import { samplesOf } from "./samples";
import { expressionScopeOf } from "./scope";
import type { ScopeEdge, ScopeNode } from "./scope";
import { describeAt, problemsIn, suggestionsAt } from "./suggest";

const nodes: ScopeNode[] = [
  {
    id: "t",
    key: "form_1",
    type: "form_trigger",
    config: {
      fields: [
        { id: "a", name: "email", label: "Email", type: "email" },
        { id: "b", name: "seats", label: "Seats", type: "number" },
      ],
    },
  },
  { id: "h", key: "http_1", type: "http_request", config: { url: "https://example.com" } },
  {
    id: "s",
    key: "set_1",
    type: "set",
    config: {
      mode: "fields",
      fields: [
        { key: "who", value: "{{ trigger.email }}" },
        { key: "first", value: "{{ nodes.http_1.body.items[0] }}" },
        { key: "note", value: "Hello {{ trigger.email }}" },
      ],
    },
  },
  { id: "l", key: "loop_1", type: "loop", config: { items: "{{ nodes.http_1.body.items }}" } },
  { id: "d", key: "discord_1", type: "discord.send_message", config: {} },
  {
    id: "c",
    key: "code_1",
    type: "code",
    config: { code: "return { total: 3, name: trigger.email }" },
  },
  { id: "x", key: "later_1", type: "wait", config: {} },
];

const edges: ScopeEdge[] = [
  { source: "t", target: "h" },
  { source: "h", target: "s" },
  { source: "s", target: "l" },
  { source: "l", sourceHandle: "each", target: "d" },
  { source: "l", sourceHandle: "done", target: "c" },
  { source: "c", target: "x" },
];

const samples = samplesOf([
  {
    nodeId: "h",
    status: "success",
    input: null,
    output: {
      status: 200,
      headers: { "content-type": "application/json" },
      body: {
        items: [
          { id: 7, title: "One", "odd key": true },
          { id: 8, title: "Two", tag: "x" },
        ],
      },
    },
  },
]);

function scopeFor(nodeId: string) {
  return expressionScopeOf({ nodeId, nodes, edges, secretNames: ["API_KEY"], samples });
}

function labelsAt(nodeId: string, body: string, explicit = false) {
  const source = parseExpression(body, 10);
  const list = suggestionsAt(source, 10 + body.length, scopeFor(nodeId), {
    explicit,
    keywords: false,
    openOnBlank: true,
  });
  return list?.items.map((item) => item.label) ?? [];
}

function itemAt(nodeId: string, body: string, label: string) {
  const source = parseExpression(body, 10);
  const list = suggestionsAt(source, 10 + body.length, scopeFor(nodeId), {
    explicit: false,
    keywords: false,
    openOnBlank: true,
  });
  return list?.items.find((item) => item.label === label);
}

describe("suggestions", () => {
  test("offers the scope when an expression is opened", () => {
    const labels = labelsAt("d", " ");
    expect(labels).toContain("trigger");
    expect(labels).toContain("nodes.http_1");
    expect(labels).toContain("loop.item");
    expect(labels).toContain("secrets.API_KEY");
    expect(labels).toContain("today");
    expect(labels).not.toContain("nodes.code_1");
  });

  test("reads form fields from the trigger's config", () => {
    expect(labelsAt("h", "trigger.")).toEqual(["email", "seats"]);
    expect(itemAt("h", "trigger.", "seats")?.detail).toBe("number");
  });

  test("lays real run data over the declared output", () => {
    expect(labelsAt("s", "nodes.http_1.").slice(0, 3)).toEqual(["status", "headers", "body"]);
    expect(labelsAt("s", "nodes.http_1.body.")).toEqual(["items"]);
    const first = labelsAt("s", "nodes.http_1.body.items[0].");
    expect(first).toEqual(expect.arrayContaining(["id", "title", "tag", "odd key"]));
    expect(itemAt("s", "nodes.http_1.body.items[0].", "id")?.shape?.example).toBe(7);
  });

  test("writes keys that are not names with brackets", () => {
    const item = itemAt("s", "nodes.http_1.body.items[0].", "odd key");
    expect(item?.insert).toBe('["odd key"]');
    expect(item?.from).toBe(10 + "nodes.http_1.body.items[0]".length);
  });

  test("offers list helpers and the first item", () => {
    const labels = labelsAt("s", "nodes.http_1.body.items.");
    expect(labels.slice(0, 2)).toEqual(["[0]", "length"]);
    expect(labels).toContain("map");
  });

  test("knows the item inside a callback", () => {
    expect(labelsAt("s", "nodes.http_1.body.items.map(item => item.")).toEqual(
      expect.arrayContaining(["id", "title"]),
    );
    expect(
      labelsAt("s", "nodes.http_1.body.items.filter(i => i.id > 1).map(i => i.title).join(', ')."),
    ).toContain("toUpperCase");
    expect(labelsAt("s", "nodes.http_1.body.items.find(({ title }) => title.")).toContain("trim");
  });

  test("follows expressions through Set, Loop and Code nodes", () => {
    expect(labelsAt("l", "nodes.set_1.")).toEqual(["who", "first", "note"]);
    expect(labelsAt("l", "nodes.set_1.first.")).toEqual(expect.arrayContaining(["id", "title"]));
    expect(labelsAt("d", "loop.item.")).toEqual(expect.arrayContaining(["id", "title"]));
    expect(labelsAt("x", "nodes.code_1.")).toEqual(["total", "name"]);
  });

  test("builds a Merge output from the nodes connected to its inputs", () => {
    const mergeOf = (config: ScopeNode["config"]) =>
      expressionScopeOf({
        nodeId: "after",
        nodes: [
          ...nodes,
          {
            id: "m",
            key: "merge_1",
            type: "merge",
            config: {
              inputs: [
                { id: "a", name: "orders", value: "{{ nodes.http_1.body.items }}" },
                { id: "b", name: "summary" },
              ],
              ...config,
            },
          },
          { id: "after", key: "set_2", type: "set", config: {} },
        ],
        edges: [
          ...edges,
          { source: "h", target: "m", targetHandle: "a" },
          { source: "c", target: "m", targetHandle: "b" },
          { source: "m", target: "after" },
        ],
        secretNames: [],
        samples,
      }).roots.nodes?.fields?.merge_1;
    expect(Object.keys(mergeOf({ mode: "object" })?.fields ?? {})).toEqual(["orders", "summary"]);
    expect(mergeOf({ mode: "object" })?.fields?.orders?.items?.fields).toHaveProperty("title");
    expect(mergeOf({ mode: "combinations" })?.items?.fields).toEqual(
      expect.objectContaining({ id: expect.anything(), total: expect.anything() }),
    );
    expect(mergeOf({ mode: "choose", choose: "summary" })?.fields).toHaveProperty("total");
  });

  test("uses declared plugin outputs before any run", () => {
    expect(labelsAt("c", "nodes.discord_1.")).toEqual(["id", "channelId", "content", "timestamp"]);
  });

  test("stays quiet inside text and numbers", () => {
    expect(labelsAt("s", '"nodes.')).toEqual([]);
    expect(labelsAt("s", "1.")).toEqual([]);
    expect(labelsAt("s", "nodes.http_1 + ")).toEqual([]);
    expect(labelsAt("s", "nodes.http_1 + ", true)).toContain("trigger");
  });

  test("completes names in code", () => {
    const code = "const rows = nodes.http_1.body.items;\nfor (const row of rows) { row.";
    const list = suggestionsAt(parseCode(code), code.length, scopeFor("s"), {
      explicit: false,
      keywords: true,
      openOnBlank: false,
    });
    expect(list?.items.map((item) => item.label)).toEqual(expect.arrayContaining(["id", "title"]));
  });
});

describe("problems", () => {
  function problems(nodeId: string, body: string) {
    return problemsIn(parseExpression(body, 0), scopeFor(nodeId), { syntax: true }).map(
      (problem) => `${problem.severity}: ${problem.message}`,
    );
  }

  test("flags nodes that cannot be read", () => {
    expect(problems("s", "nodes.htp_1.status")).toEqual([
      "error: There is no node with the key htp_1. Did you mean http_1?",
    ]);
    expect(problems("s", "nodes.code_1.total")[0]).toStartWith(
      "warning: code_1 does not run before set_1",
    );
    expect(problems("s", "secrets.API")[0]).toStartWith("warning: There is no secret named API.");
    expect(problems("s", "loop.item")).toEqual([
      "warning: loop is only set inside the Each branch of a Loop node.",
    ]);
  });

  test("hints at keys that were not in the data", () => {
    expect(problems("s", "nodes.http_1.body.items[0].titel")).toEqual([
      "info: titel was not in nodes.http_1.body.items[0] on the last run. Did you mean title?",
    ]);
    expect(problems("s", "nodes.http_1.body.items.map(i => i.id).join(',')")).toEqual([]);
    expect(problems("s", "nodes.http_1.headers.anything")).toEqual([]);
  });

  test("flags broken JavaScript once", () => {
    expect(problems("s", "nodes.http_1.")).toHaveLength(1);
    expect(problems("s", "{ a: 1 }")).toEqual([]);
  });
});

describe("descriptions", () => {
  test("describes a path under the pointer", () => {
    const body = "nodes.http_1.status";
    const found = describeAt(parseExpression(body, 0), body.length - 2, scopeFor("s"));
    expect(found?.title).toBe("nodes.http_1.status");
    expect(found?.detail).toBe("number");
    expect(found?.shape?.example).toBe(200);
  });
});
