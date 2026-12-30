import { describe, expect, test } from "bun:test";

import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { sampleOutputOf } from "@repo/engine/registry";

import { mockNodeTestScope, runNodeTestScope } from "./node-test-scope";
import type { RecordedStep } from "./node-test-scope";

function node(id: string, type: string, config: Record<string, JsonValue> = {}) {
  return { id, key: id, type, config, position: { x: 0, y: 0 }, onError: "stop" as const };
}

function edge(source: string, target: string, sourceHandle = "out") {
  return { id: `${source}-${target}`, source, target, sourceHandle };
}

const graph: WorkflowGraph = {
  nodes: [
    node("manual_1", "manual_trigger"),
    node("http_1", "http_request", { url: "https://example.com" }),
    node("loop_1", "loop", { items: "{{ nodes.http_1.body.items }}" }),
    node("set_1", "set"),
    node("code_1", "code", { code: "return 1;" }),
    node("set_2", "set"),
  ],
  edges: [
    edge("manual_1", "http_1"),
    edge("http_1", "loop_1"),
    edge("loop_1", "set_1", "each"),
    edge("loop_1", "code_1", "done"),
    edge("code_1", "set_2"),
  ],
};

function step(
  nodeId: string,
  seq: number,
  output: JsonValue,
  extra: Partial<RecordedStep> = {},
): RecordedStep {
  return { nodeId, seq, status: "success", input: null, output, ...extra };
}

describe("mockNodeTestScope", () => {
  test("gives example outputs of the nodes the target can read", () => {
    const { scope, warnings } = mockNodeTestScope(graph, "set_2");
    expect(scope.trigger).toEqual(sampleOutputOf("manual_trigger", {}) ?? {});
    expect(Object.keys(scope.nodes).sort()).toEqual(["code_1", "http_1", "loop_1", "set_1"]);
    expect(scope.nodes.http_1).toEqual(sampleOutputOf("http_request", graph.nodes[1]!.config));
    expect(scope.loop).toBeNull();
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("example values");
  });

  test("leaves out the node itself and nodes after it", () => {
    const { scope } = mockNodeTestScope(graph, "http_1");
    expect(Object.keys(scope.nodes)).toEqual([]);
  });

  test("sets loop for a node inside a loop body", () => {
    const withItems: WorkflowGraph = {
      ...graph,
      nodes: graph.nodes.map((item) =>
        item.id === "loop_1" ? { ...item, config: { items: "{{ trigger.list }}" } } : item,
      ),
    };
    const { scope } = mockNodeTestScope(withItems, "set_1");
    expect(scope.loop?.index).toBe(0);
    expect(Object.keys(scope.nodes).sort()).toEqual(["http_1", "loop_1"]);
  });

  test("falls back to an empty trigger when the graph has none", () => {
    const { scope } = mockNodeTestScope({ nodes: [node("set_1", "set")], edges: [] }, "set_1");
    expect(scope.trigger).toEqual({});
  });
});

describe("runNodeTestScope", () => {
  test("uses the last successful output of each node and the run input", () => {
    const { scope, warnings } = runNodeTestScope(graph, "set_2", {
      input: { name: "Ada" },
      steps: [
        step("http_1", 1, { status: 200, body: { items: [1, 2] } }),
        step("loop_1", 2, [1, 2], { input: { items: [1, 2] } }),
        step("set_1", 3, { pass: 1 }),
        step("set_1", 4, { pass: 2 }),
        step("code_1", 5, null, { status: "error" }),
      ],
    });
    expect(scope.trigger).toEqual({ name: "Ada" });
    expect(scope.nodes.http_1).toEqual({ status: 200, body: { items: [1, 2] } });
    expect(scope.nodes.set_1).toEqual({ pass: 2 });
    expect(scope.nodes.code_1).toEqual(sampleOutputOf("code", graph.nodes[4]!.config));
    expect(warnings.some((text) => text.includes("code_1"))).toBe(true);
  });

  test("uses the last loop item and its index inside a loop", () => {
    const { scope, warnings } = runNodeTestScope(graph, "set_1", {
      input: {},
      steps: [
        step("http_1", 1, { body: { items: ["a", "b", "c"] } }),
        step("loop_1", 2, [], { input: { items: ["a", "b", "c"] } }),
      ],
    });
    expect(scope.loop).toEqual({ item: "c", index: 2 });
    expect(warnings.some((text) => text.includes("last item"))).toBe(true);
  });

  test("uses the last batch of a loop with a batch size", () => {
    const batched: WorkflowGraph = {
      ...graph,
      nodes: graph.nodes.map((item) =>
        item.id === "loop_1" ? { ...item, config: { ...item.config, batchSize: "2" } } : item,
      ),
    };
    const { scope } = runNodeTestScope(batched, "set_1", {
      input: {},
      steps: [
        step("http_1", 1, { body: { items: ["a", "b", "c"] } }),
        step("loop_1", 2, [], { input: { items: ["a", "b", "c"], batchSize: 2 } }),
      ],
    });
    expect(scope.loop).toEqual({ item: "c", index: 1, items: ["c"] });
    expect(mockNodeTestScope(batched, "set_1").scope.loop?.items).toBeInstanceOf(Array);
  });

  test("uses the pass a Stop Loop node ended the loop on", () => {
    const { scope, warnings } = runNodeTestScope(graph, "set_1", {
      input: {},
      steps: [
        step("http_1", 1, { body: { items: ["a", "b", "c", "d"] } }),
        step("loop_1", 2, [1, 2], { input: { items: ["a", "b", "c", "d"] } }),
        step("set_1", 3, 1),
        step("set_1", 4, 2),
      ],
    });
    expect(scope.loop).toEqual({ item: "b", index: 1 });
    expect(warnings.some((text) => text.includes("stopped after pass 2 of 4"))).toBe(true);
  });

  test("reads a batch size written as an expression", () => {
    const templated: WorkflowGraph = {
      ...graph,
      nodes: graph.nodes.map((item) =>
        item.id === "loop_1"
          ? { ...item, config: { ...item.config, batchSize: "{{ nodes.http_1.body.size }}" } }
          : item,
      ),
    };
    const steps = [step("http_1", 1, { body: { items: ["a", "b", "c"], size: 2 } })];
    const stopped = runNodeTestScope(templated, "set_1", {
      input: {},
      steps: [...steps, step("set_1", 3, 1), step("set_1", 4, 2)],
    });
    expect(stopped.scope.loop).toEqual({ item: "c", index: 1, items: ["c"] });
    const finished = runNodeTestScope(templated, "set_1", {
      input: {},
      steps: [...steps, step("loop_1", 2, [], { input: { items: ["a", "b", "c"], batchSize: 2 } })],
    });
    expect(finished.scope.loop).toEqual({ item: "c", index: 1, items: ["c"] });
  });

  test("uses the last pass of a loop that repeats until a condition", () => {
    const until: WorkflowGraph = {
      ...graph,
      nodes: graph.nodes.map((item) =>
        item.id === "loop_1" ? { ...item, config: { mode: "until", until: "{{ true }}" } } : item,
      ),
    };
    const { scope } = runNodeTestScope(until, "set_1", {
      input: {},
      steps: [step("loop_1", 2, [1, 2]), step("set_1", 3, 1), step("set_1", 4, 2)],
    });
    expect(scope.loop).toEqual({ item: null, index: 1, items: [] });
    expect(mockNodeTestScope(until, "set_1").scope.loop).toEqual({
      item: null,
      index: 0,
      items: [],
    });
  });

  test("uses the pass a loop stopped on when a node inside it failed", () => {
    const items = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];
    const { scope, warnings } = runNodeTestScope(graph, "set_1", {
      input: {},
      steps: [
        step("http_1", 1, { body: { items } }),
        step("set_1", 3, { pass: 1 }),
        step("set_1", 4, { pass: 2 }),
        step("set_1", 5, null, { status: "error" }),
      ],
    });
    expect(scope.loop).toEqual({ item: "c", index: 2 });
    expect(scope.nodes.http_1).toEqual({ body: { items } });
    expect(warnings.some((text) => text.includes("stopped on pass 3"))).toBe(true);
    expect(warnings.some((text) => text.includes("last item"))).toBe(false);
  });

  test("counts only the passes after the last finished run of a nested loop", () => {
    const { scope, warnings } = runNodeTestScope(graph, "set_1", {
      input: {},
      steps: [
        step("http_1", 1, { body: { items: ["a", "b", "c"] } }),
        step("loop_1", 2, [1, 2], { input: { items: ["x", "y"] } }),
        step("set_1", 3, {}),
        step("set_1", 4, {}),
        step("set_1", 6, {}),
        step("set_1", 7, {}),
      ],
    });
    expect(scope.loop).toEqual({ item: "b", index: 1 });
    expect(warnings.some((text) => text.includes("stopped on pass 2"))).toBe(true);
  });

  test("keeps the pass within the items", () => {
    const { scope } = runNodeTestScope(graph, "set_1", {
      input: {},
      steps: [
        step("http_1", 1, { body: { items: ["a", "b"] } }),
        step("set_1", 3, {}),
        step("set_1", 4, {}),
        step("set_1", 5, {}),
      ],
    });
    expect(scope.loop).toEqual({ item: "b", index: 1 });
  });

  test("falls back to an example loop item when the loop did not record its items", () => {
    const { scope, warnings } = runNodeTestScope(graph, "set_1", {
      input: {},
      steps: [step("http_1", 1, { body: { items: ["a", "b"] } })],
    });
    expect(scope.loop).toEqual({ item: "a", index: 0 });
    expect(warnings.some((text) => text.includes("loop_1"))).toBe(true);
  });

  test("warns about values that were stored cut, secrets and files", () => {
    const { warnings } = runNodeTestScope(graph, "loop_1", {
      input: { truncated: true, preview: "{" },
      steps: [
        step("http_1", 1, {
          token: "[secret]",
          file: { base64: "[12 bytes of file data are not recorded]" },
        }),
      ],
    });
    expect(warnings.some((text) => text.includes("the trigger") && text.includes("cut"))).toBe(
      true,
    );
    expect(warnings.some((text) => text.includes("[secret]"))).toBe(true);
    expect(warnings.some((text) => text.includes("Files"))).toBe(true);
  });

  test("keys outputs by the node key in the current graph", () => {
    const renamed: WorkflowGraph = {
      ...graph,
      nodes: graph.nodes.map((item) => (item.id === "http_1" ? { ...item, key: "fetch" } : item)),
    };
    const { scope } = runNodeTestScope(renamed, "loop_1", {
      input: {},
      steps: [step("http_1", 1, { ok: true })],
    });
    expect(scope.nodes).toEqual({ fetch: { ok: true } });
  });
});
