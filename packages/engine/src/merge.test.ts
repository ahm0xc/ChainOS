import { describe, expect, test } from "bun:test";

import { executeWorkflow } from "./execute.ts";
import { canonicalGraphJson, workflowGraphSchema } from "./graph.ts";
import type { GraphEdge, GraphNode, JsonValue, NodeType, WorkflowGraph } from "./graph.ts";
import { mergeOutputShape } from "./plugins/core/merge.ts";
import { coreConfigSchemas } from "./plugins/core/schemas.ts";
import { out } from "./plugins/output.ts";
import { inputHandlesOf, nodeOf } from "./plugins/registry.ts";
import { runSingleNode } from "./run-single-node.ts";
import { defaultLimits } from "./types.ts";
import type { EngineHost, ResumeInput, StepRecord } from "./types.ts";
import { validateGraph } from "./validate.ts";

let column = 0;

function node(
  id: string,
  type: NodeType,
  config: Record<string, JsonValue> = {},
  onError: GraphNode["onError"] = "stop",
): GraphNode {
  return { id, type, key: id, position: { x: column++ * 100, y: 0 }, config, onError };
}

function edge(source: string, target: string, sourceHandle = "out"): GraphEdge {
  return { id: `${source}:${sourceHandle}:${target}`, source, sourceHandle, target };
}

function into(source: string, input: string, sourceHandle = "out"): GraphEdge {
  return {
    id: `${source}:${sourceHandle}:merge:${input}`,
    source,
    sourceHandle,
    target: "merge",
    targetHandle: input,
  };
}

function json(id: string, value: JsonValue, onError: GraphNode["onError"] = "stop") {
  return node(id, "set", { mode: "json", json: JSON.stringify(value) }, onError);
}

function inputsOf(...names: string[]) {
  return names.map((name) => ({ id: name, name }));
}

function merge(config: Record<string, JsonValue> = {}, onError: GraphNode["onError"] = "stop") {
  return node("merge", "merge", { inputs: inputsOf("a", "b"), ...config }, onError);
}

const host: EngineHost = {
  storage: {
    get: async () => null,
    set: async () => undefined,
    delete: async () => undefined,
    increment: async (_key, by) => by,
  },
  runWorkflow: async () => ({ output: null }),
  respond: () => undefined,
};

async function run(
  graph: WorkflowGraph,
  extra: { payload?: JsonValue; resume?: ResumeInput } = {},
) {
  const steps: StepRecord[] = [];
  const result = await executeWorkflow({
    graph,
    triggerNodeId: "start",
    triggerPayload: extra.payload ?? {},
    secrets: {},
    resume: extra.resume,
    host,
    limits: defaultLimits,
    onStep: (step) => {
      steps.push(step);
    },
  });
  const byNode = (id: string) => steps.filter((step) => step.nodeId === id);
  return { result, steps, byNode };
}

function twoInputs(a: JsonValue, b: JsonValue, config: Record<string, JsonValue> = {}) {
  return {
    nodes: [node("start", "manual_trigger"), json("left", a), json("right", b), merge(config)],
    edges: [edge("start", "left"), edge("start", "right"), into("left", "a"), into("right", "b")],
  };
}

async function merged(a: JsonValue, b: JsonValue, config: Record<string, JsonValue> = {}) {
  const { result } = await run(twoInputs(a, b, config));
  if (result.status !== "success") throw new Error(result.error?.message ?? result.status);
  return result.output;
}

const orders = [
  { id: 1, customer: 7, total: 20 },
  { id: 2, customer: 8, total: 35 },
  { id: 3, customer: 7, total: 5 },
  { id: 4, customer: 99, total: 1 },
];
const customers = [
  { customer: 7, name: "Ada", total: 0 },
  { customer: "8", name: "Grace", total: 0 },
  { customer: 9, name: "Edsger", total: 0 },
];

describe("merge modes", () => {
  test("append makes one list, spreading lists, keeping single values and dropping null", async () => {
    expect(await merged([1, 2], [3])).toEqual([1, 2, 3]);
    expect(await merged({ id: 1 }, [{ id: 2 }])).toEqual([{ id: 1 }, { id: 2 }]);
    expect(await merged(null, ["only"])).toEqual(["only"]);
  });

  test("object returns each input under its name", async () => {
    expect(await merged([1], { ok: true }, { mode: "object" })).toEqual({
      a: [1],
      b: { ok: true },
    });
  });

  test("match joins items that share a field, and the later input wins a clash", async () => {
    expect(await merged(orders, customers, { mode: "match", matchOn: "customer" })).toEqual([
      { id: 1, customer: 7, total: 0, name: "Ada" },
      { id: 3, customer: 7, total: 0, name: "Ada" },
      { id: 2, customer: "8", total: 0, name: "Grace" },
    ]);
  });

  test("match keeps all items, the first input's items, or the unmatched ones", async () => {
    const config = { mode: "match", matchOn: "customer", clash: "earlier" };
    const ids = (output: JsonValue) =>
      (output as { id?: number; name?: string }[]).map((item) => item.id ?? item.name);
    expect(ids(await merged(orders, customers, { ...config, keep: "all" }))).toEqual([
      1,
      3,
      2,
      4,
      "Edsger",
    ]);
    expect(ids(await merged(orders, customers, { ...config, keep: "first" }))).toEqual([
      1, 3, 2, 4,
    ]);
    const byCustomer = (await merged(customers, orders, { ...config, keep: "first" })) as {
      name: string;
    }[];
    expect(byCustomer.map((item) => item.name)).toEqual(["Ada", "Ada", "Grace", "Edsger"]);
    expect(ids(await merged(orders, customers, { ...config, keep: "unmatched" }))).toEqual([
      4,
      "Edsger",
    ]);
  });

  test("match can use the first match only, and a different field name per input", async () => {
    const config = {
      mode: "match",
      matchOn: "customer",
      inputs: [
        { id: "a", name: "a", matchOn: "" },
        { id: "b", name: "b", matchOn: "ref.id" },
      ],
    };
    const people = [{ ref: { id: 7 }, name: "Ada" }];
    expect(await merged(orders, people, { ...config, multiple: "first" })).toEqual([
      { id: 1, customer: 7, total: 20, ref: { id: 7 }, name: "Ada" },
    ]);
    expect(await merged(orders, people, config)).toHaveLength(2);
  });

  test("items without the match field never match each other", async () => {
    const config = { mode: "match", matchOn: "email", keep: "all" };
    expect(await merged([{ n: 1 }, { n: 2, email: null }], [{ n: 3 }], config)).toEqual([
      { n: 1 },
      { n: 2, email: null },
      { n: 3 },
    ]);
  });

  test("a clash can prefer the earlier input, merge nested objects, or keep inputs apart", async () => {
    const left = [{ id: 1, meta: { a: 1, shared: "left" } }];
    const right = [{ id: 1, meta: { b: 2, shared: "right" } }];
    const config = { mode: "match", matchOn: "id" };
    expect(await merged(left, right, { ...config, clash: "earlier" })).toEqual(left);
    expect(await merged(left, right, { ...config, clash: "deepLater" })).toEqual([
      { id: 1, meta: { a: 1, shared: "right", b: 2 } },
    ]);
    expect(await merged(left, right, { ...config, clash: "deepEarlier" })).toEqual([
      { id: 1, meta: { a: 1, shared: "left", b: 2 } },
    ]);
    expect(await merged(left, right, { ...config, clash: "nest" })).toEqual([
      { a: left[0]!, b: right[0]! },
    ]);
  });

  test("position joins items by their place in each list", async () => {
    const config = { mode: "position" };
    expect(await merged([{ x: 1 }, { x: 2 }], [{ y: 1 }], config)).toEqual([{ x: 1, y: 1 }]);
    expect(await merged([{ x: 1 }, { x: 2 }], [{ y: 1 }], { ...config, keep: "all" })).toEqual([
      { x: 1, y: 1 },
      { x: 2 },
    ]);
    expect(await merged(["red", "blue"], [1, 2], config)).toEqual([
      { a: "red", b: 1 },
      { a: "blue", b: 2 },
    ]);
  });

  test("combinations pairs every item with every other", async () => {
    expect(
      await merged([{ size: "S" }, { size: "M" }], [{ color: "red" }, { color: "blue" }], {
        mode: "combinations",
      }),
    ).toEqual([
      { size: "S", color: "red" },
      { size: "S", color: "blue" },
      { size: "M", color: "red" },
      { size: "M", color: "blue" },
    ]);
    expect(await merged([{ size: "S" }], [], { mode: "combinations" })).toEqual([]);
  });

  test("a merge that would return too many items fails with a clear message", async () => {
    const many = Array.from({ length: 400 }, (_item, index) => ({ index }));
    const { result } = await run(twoInputs(many, many, { mode: "combinations" }));
    expect(result.status).toBe("error");
    expect(result.error?.message).toContain("more than 100000 items");
  });

  test("choose passes one input through unchanged", async () => {
    expect(await merged({ from: "a" }, { from: "b" }, { mode: "choose" })).toEqual({ from: "a" });
    expect(await merged({ from: "a" }, [1, 2], { mode: "choose", choose: "b" })).toEqual([1, 2]);
  });

  test("an input can take a part of the connected node's output", async () => {
    const graph = twoInputs({ body: { items: [1, 2] } }, [3], {
      inputs: [
        { id: "a", name: "a", value: "{{ nodes.left.body.items }}" },
        { id: "b", name: "b" },
      ],
    });
    const { result, byNode } = await run(graph);
    expect(result.output).toEqual([1, 2, 3]);
    expect(byNode("merge")[0]?.input).toEqual({
      mode: "append",
      inputs: {
        a: { status: "arrived", from: "left", value: [1, 2] },
        b: { status: "arrived", from: "right", value: [3] },
      },
    });
  });
});

describe("merge with more than two inputs", () => {
  const three = (config: Record<string, JsonValue>): WorkflowGraph => ({
    nodes: [
      node("start", "manual_trigger"),
      json("one", [
        { id: 1, a: true },
        { id: 2, a: true },
      ]),
      json("two", [
        { id: 2, b: true },
        { id: 1, b: true },
      ]),
      json("three", [{ id: 1, c: true }]),
      node("merge", "merge", { inputs: inputsOf("a", "b", "c"), ...config }),
    ],
    edges: [
      edge("start", "one"),
      edge("start", "two"),
      edge("start", "three"),
      into("one", "a"),
      into("two", "b"),
      into("three", "c"),
    ],
  });

  test("append keeps the order of the inputs, not the order branches finished", async () => {
    const { result } = await run(three({}));
    expect((result.output as { id: number }[]).map((item) => item.id)).toEqual([1, 2, 2, 1, 1]);
  });

  test("match joins across every input", async () => {
    const inner = await run(three({ mode: "match", matchOn: "id" }));
    expect(inner.result.output).toEqual([{ id: 1, a: true, b: true, c: true }]);
    const outer = await run(three({ mode: "match", matchOn: "id", keep: "all" }));
    expect(outer.result.output).toEqual([
      { id: 1, a: true, b: true, c: true },
      { id: 2, a: true, b: true },
    ]);
  });

  test("combinations multiplies every input", async () => {
    const { result } = await run(three({ mode: "combinations", clash: "nest" }));
    expect(result.output).toHaveLength(4);
  });
});

describe("merge inputs that do not arrive", () => {
  const afterIf = (config: Record<string, JsonValue>, amount = 20): WorkflowGraph => ({
    nodes: [
      node("start", "manual_trigger"),
      node("check", "if", { condition: `{{ ${amount} > 10 }}` }),
      json("big", { size: "big" }),
      json("small", { size: "small" }),
      merge(config),
      node("after", "set", { fields: [{ key: "got", value: "{{ nodes.merge }}" }] }),
    ],
    edges: [
      edge("start", "check"),
      edge("check", "big", "true"),
      edge("check", "small", "false"),
      into("big", "a"),
      into("small", "b"),
      edge("merge", "after"),
    ],
  });

  test("by default the inputs that arrived are merged", async () => {
    const { result, byNode } = await run(afterIf({}));
    expect(result.output).toEqual({ got: [{ size: "big" }] });
    expect(byNode("merge")[0]?.input).toEqual({
      mode: "append",
      inputs: {
        a: { status: "arrived", from: "big", value: { size: "big" } },
        b: { status: "skipped", from: "small", value: null },
      },
    });
  });

  test("choose gives whichever side of an If ran", async () => {
    expect((await run(afterIf({ mode: "choose" }))).result.output).toEqual({
      got: { size: "big" },
    });
    expect((await run(afterIf({ mode: "choose" }, 1))).result.output).toEqual({
      got: { size: "small" },
    });
    expect((await run(afterIf({ mode: "choose", choose: "a" }, 1))).result.output).toEqual({
      got: null,
    });
  });

  test("object leaves a skipped input null", async () => {
    const { result } = await run(afterIf({ mode: "object" }, 1));
    expect(result.output).toEqual({ got: { a: null, b: { size: "small" } } });
  });

  test("a join treats an input that did not arrive as empty, whichever input it is", async () => {
    const joinAfterIf = (config: Record<string, JsonValue>): WorkflowGraph => ({
      nodes: [
        node("start", "manual_trigger"),
        node("check", "if", { condition: "false" }),
        json("one", [{ id: 1, a: true }]),
        json("two", [{ id: 1, b: true }]),
        json("three", [{ id: 1, c: true }]),
        node("merge", "merge", {
          mode: "match",
          matchOn: "id",
          inputs: inputsOf("a", "b", "c"),
          ...config,
        }),
      ],
      edges: [
        edge("start", "check"),
        edge("check", "one", "true"),
        edge("start", "two"),
        edge("start", "three"),
        into("one", "a"),
        into("two", "b"),
        into("three", "c"),
      ],
    });
    expect((await run(joinAfterIf({ keep: "first" }))).result.output).toEqual([]);
    expect((await run(joinAfterIf({ keep: "matches" }))).result.output).toEqual([]);
    expect((await run(joinAfterIf({ mode: "combinations" }))).result.output).toEqual([]);
    const everything = [{ id: 1, b: true, c: true }];
    expect((await run(joinAfterIf({ keep: "all" }))).result.output).toEqual(everything);
    expect((await run(joinAfterIf({ keep: "unmatched" }))).result.output).toEqual(everything);
  });

  test("it can skip itself and what follows", async () => {
    const { result, steps, byNode } = await run(afterIf({ missing: "skip" }));
    expect(result.status).toBe("success");
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "check", "big", "merge"]);
    expect(byNode("merge")[0]?.output).toBeNull();
  });

  test("it can fail and name the input", async () => {
    const { result } = await run(afterIf({ missing: "fail" }));
    expect(result.status).toBe("error");
    expect(result.error).toEqual({
      message: "This input did not arrive: b (the branch from small was not taken).",
      nodeId: "merge",
    });
  });

  const afterFailure = (onError: GraphNode["onError"], edges: GraphEdge[], config = {}) => ({
    nodes: [
      node("start", "manual_trigger"),
      node("fetch", "code", { code: 'throw new Error("boom")' }, onError),
      json("right", [2]),
      merge(config),
    ],
    edges: [edge("start", "fetch"), edge("start", "right"), into("right", "b"), ...edges],
  });

  test("a node that failed and continued does not put its error in the merge", async () => {
    const { result, byNode } = await run(afterFailure("continue", [into("fetch", "a")]));
    expect(result.status).toBe("success");
    expect(result.output).toEqual([2]);
    expect(byNode("merge")[0]?.input).toMatchObject({
      inputs: { a: { status: "failed", from: "fetch", value: null } },
    });
  });

  test("a failed input counts as missing", async () => {
    const { result } = await run(
      afterFailure("continue", [into("fetch", "a")], { missing: "fail" }),
    );
    expect(result.error?.message).toBe("This input did not arrive: a (fetch failed).");
  });

  test("the normal output of a node that took its error output does not arrive", async () => {
    const { result, byNode } = await run(afterFailure("errorOutput", [into("fetch", "a")]));
    expect(result.output).toEqual([2]);
    expect(byNode("merge")[0]?.input).toMatchObject({ inputs: { a: { status: "skipped" } } });
  });

  test("an error output wired to an input arrives with the error", async () => {
    const { result } = await run(afterFailure("errorOutput", [into("fetch", "a", "error")]));
    expect(result.output).toEqual([{ error: "boom" }, 2]);
  });

  test("a failed input is still failed after the run pauses and resumes", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("fetch", "code", { code: 'throw new Error("boom")' }, "continue"),
        node("pause", "wait", { resume: "webhook" }),
        merge({ mode: "object" }),
      ],
      edges: [
        edge("start", "fetch"),
        edge("start", "pause"),
        into("fetch", "a"),
        into("pause", "b"),
      ],
    };
    const first = await run(graph);
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    const saved = JSON.parse(
      JSON.stringify({ journal: first.result.journal, wait: first.result.wait }),
    ) as Pick<ResumeInput, "journal" | "wait">;
    const second = await run(graph, { resume: { ...saved, payload: { resumedBy: "manual" } } });
    expect(second.result.status).toBe("success");
    expect(second.result.output).toMatchObject({ a: null, b: { resumedBy: "manual" } });
  });
});

describe("merge inside a loop", () => {
  test("reads the loop item and a node outside the loop as inputs", async () => {
    const { result } = await run({
      nodes: [
        node("start", "manual_trigger"),
        json("base", { currency: "EUR" }),
        node("each", "loop", { items: "{{ [{ id: 1 }, { id: 2 }] }}" }),
        merge({ mode: "combinations" }),
        node("end", "set", { fields: [{ key: "all", value: "{{ nodes.each }}" }] }),
      ],
      edges: [
        edge("start", "base"),
        edge("base", "each"),
        into("each", "a", "each"),
        into("base", "b"),
        edge("each", "end", "done"),
      ],
    });
    expect(result.output).toEqual({
      all: [[{ id: 1, currency: "EUR" }], [{ id: 2, currency: "EUR" }]],
    });
  });
});

describe("merge inside a loop beside another branch", () => {
  const beside: WorkflowGraph = {
    nodes: [
      node("start", "manual_trigger"),
      node("side", "code", {
        code: "await new Promise((resolve) => resolve(1)); return { ready: true }",
      }),
      node("each", "loop", { items: "{{ [1, 2, 3] }}" }),
      merge({ mode: "object" }),
    ],
    edges: [
      edge("start", "side"),
      edge("start", "each"),
      into("each", "a", "each"),
      into("side", "b"),
    ],
  };
  const message =
    "merge: side runs beside the loop each, not before it, so its result may not be ready inside the loop. Connect side so it runs before each, or move merge after the loop.";

  test("an input from a node that does not run before the loop is rejected", () => {
    expect(validateGraph(beside).map((issue) => issue.message)).toEqual([message]);
  });

  test("a run fails instead of reading the input as skipped", async () => {
    const { result, byNode } = await run(beside);
    expect(result.status).toBe("error");
    expect(result.error).toEqual({ message, nodeId: "merge" });
    expect(byNode("merge")).toHaveLength(0);
  });

  test("the same input is fine once its node runs before the loop", async () => {
    const before = {
      ...beside,
      edges: [edge("start", "side"), edge("side", "each"), ...beside.edges.slice(2)],
    };
    expect(validateGraph(before)).toEqual([]);
    const { result, byNode } = await run(before);
    expect(result.status).toBe("success");
    expect(byNode("merge").map((step) => step.output)).toEqual(
      [1, 2, 3].map((item) => ({ a: item, b: { ready: true } })),
    );
  });
});

describe("merge inside batch and until loops", () => {
  test("an input from a batched loop's each output is the batch", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        json("base", { currency: "EUR" }),
        node("each", "loop", { items: "{{ [1, 2, 3, 4, 5] }}", batchSize: "2" }),
        merge({ mode: "object" }),
      ],
      edges: [
        edge("start", "base"),
        edge("base", "each"),
        into("each", "a", "each"),
        into("base", "b"),
      ],
    };
    expect(validateGraph(graph)).toEqual([]);
    const { result, byNode } = await run(graph);
    expect(result.status).toBe("success");
    expect(byNode("merge").map((step) => step.output)).toEqual(
      [[1, 2], [3, 4], [5]].map((batch) => ({ a: batch, b: { currency: "EUR" } })),
    );
  });

  test("a Stop Loop node after a merge ends the loop and keeps the merged passes", async () => {
    const { result, byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        json("base", { currency: "EUR" }),
        node("each", "loop", { items: "{{ [1, 2, 3, 4] }}" }),
        merge({ mode: "object" }),
        node("found", "if", { condition: "{{ nodes.merge.a === 2 }}" }),
        node("stop", "stop_loop"),
        node("end", "set", { fields: [{ key: "all", value: "{{ nodes.each }}" }] }),
      ],
      edges: [
        edge("start", "base"),
        edge("base", "each"),
        into("each", "a", "each"),
        into("base", "b"),
        edge("merge", "found"),
        edge("found", "stop", "true"),
        edge("each", "end", "done"),
      ],
    });
    expect(result.status).toBe("success");
    expect(byNode("merge").map((step) => step.output)).toEqual(
      [1, 2].map((item) => ({ a: item, b: { currency: "EUR" } })),
    );
    expect(byNode("stop")).toHaveLength(1);
  });

  test("a merge in an until loop waits for a branch that paused, across the resume", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("poll", "loop", { mode: "until", until: "{{ nodes.count.n >= 3 }}", maxPasses: "5" }),
        node("count", "set", { fields: [{ key: "n", value: "{{ loop.index + 1 }}" }] }),
        node("gate", "if", { condition: "{{ loop.index === 1 }}" }),
        node("pause", "wait", { resume: "webhook" }),
        merge({ mode: "object" }),
        node("end", "set", { fields: [{ key: "passes", value: "{{ nodes.poll.length }}" }] }),
      ],
      edges: [
        edge("start", "poll"),
        edge("poll", "count", "each"),
        edge("poll", "gate", "each"),
        edge("gate", "pause", "true"),
        into("count", "a"),
        into("pause", "b"),
        edge("poll", "end", "done"),
      ],
    };
    expect(validateGraph(graph)).toEqual([]);
    const first = await run(graph);
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    expect(first.byNode("merge").map((step) => step.output)).toEqual([{ a: { n: 1 }, b: null }]);
    const saved = JSON.parse(
      JSON.stringify({ journal: first.result.journal, wait: first.result.wait }),
    ) as Pick<ResumeInput, "journal" | "wait">;
    const second = await run(graph, { resume: { ...saved, payload: { resumedBy: "manual" } } });
    expect(second.result.status).toBe("success");
    expect(second.result.output).toEqual({ passes: 3 });
    const outputs = second.byNode("merge").map((step) => step.output);
    expect(outputs).toHaveLength(2);
    expect(outputs[0]).toMatchObject({ a: { n: 2 }, b: { resumedBy: "manual" } });
    expect(outputs[1]).toEqual({ a: { n: 3 }, b: null });
  });

  test("an input beside a batched or until loop is still rejected", () => {
    const configs: Record<string, JsonValue>[] = [
      { items: "{{ [1, 2, 3] }}", batchSize: "2" },
      { mode: "until", until: "{{ false }}", maxPasses: "3" },
    ];
    for (const config of configs) {
      const graph: WorkflowGraph = {
        nodes: [
          node("start", "manual_trigger"),
          json("side", { ready: true }),
          node("each", "loop", config),
          merge({ mode: "object" }),
        ],
        edges: [
          edge("start", "side"),
          edge("start", "each"),
          into("each", "a", "each"),
          into("side", "b"),
        ],
      };
      expect(validateGraph(graph).map((issue) => issue.message)).toEqual([
        "merge: side runs beside the loop each, not before it, so its result may not be ready inside the loop. Connect side so it runs before each, or move merge after the loop.",
      ]);
    }
  });

  test("a connection from a merge's output is not taken for a missing output", () => {
    const graph = twoInputs([1], [2]);
    graph.nodes.push(json("after", { done: true }));
    graph.edges.push(edge("merge", "after"));
    expect(validateGraph(graph)).toEqual([]);
    graph.edges.push(edge("merge", "after", "gone"));
    expect(validateGraph(graph).map((issue) => issue.message)).toContain(
      "merge: A connection leaves the output gone, which this node no longer has. Remove the connection or draw it from another output.",
    );
  });
});

describe("merge and the rest of the graph", () => {
  test("a node without inputs still joins branches the way it always has", async () => {
    const { result, steps } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("check", "if", { condition: "true" }),
        json("yes", { branch: "yes" }),
        json("no", { branch: "no" }),
        node("join", "set", {
          fields: [{ key: "picked", value: "{{ (nodes.yes ?? nodes.no).branch }}" }],
        }),
      ],
      edges: [
        edge("start", "check"),
        edge("check", "yes", "true"),
        edge("check", "no", "false"),
        { ...edge("yes", "join"), targetHandle: "ignored" },
        edge("no", "join"),
      ],
    });
    expect(result.output).toEqual({ picked: "yes" });
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "check", "yes", "join"]);
  });

  test("a connection without an input keeps its hash, and an input changes it", () => {
    const graph = twoInputs([1], [2]);
    const bare = { ...graph, edges: graph.edges.map(({ targetHandle: _input, ...rest }) => rest) };
    expect(canonicalGraphJson(bare)).not.toContain("targetHandle");
    expect(canonicalGraphJson(graph)).not.toBe(canonicalGraphJson(bare));
    expect(workflowGraphSchema.parse(graph).edges[2]?.targetHandle).toBe("a");
  });

  test("validation asks for one connection on every input", () => {
    const messages = (graph: WorkflowGraph) => validateGraph(graph).map((issue) => issue.message);
    const graph = twoInputs([1], [2]);
    expect(messages(graph)).toEqual([]);
    expect(messages({ ...graph, edges: graph.edges.slice(0, 3) })).toEqual([
      "merge: Nothing is connected to the input b. Connect a node or remove it.",
    ]);
    expect(messages({ ...graph, edges: [...graph.edges.slice(0, 3), into("right", "a")] })).toEqual(
      [
        "merge: The input a has 2 connections. An input takes one, so add an input for each.",
        "merge: Nothing is connected to the input b. Connect a node or remove it.",
      ],
    );
    expect(messages({ ...graph, edges: [...graph.edges, edge("start", "merge")] })).toEqual([
      "merge: start is connected to this node but not to one of its inputs. Connect it to a or b.",
    ]);
  });

  test("validation checks input names, the match field and the chosen input", () => {
    const issueOf = (config: Record<string, JsonValue>) =>
      validateGraph(twoInputs([1], [2], config))[0]?.message;
    expect(issueOf({ inputs: [{ id: "a", name: "a" }] })).toBe(
      "merge: The inputs are not valid. A Merge takes 2 to 10 inputs.",
    );
    expect(
      issueOf({
        inputs: [
          { id: "a", name: "same" },
          { id: "b", name: "same" },
        ],
      }),
    ).toBe("merge: Two inputs share the name same.");
    expect(
      issueOf({
        inputs: [
          { id: "a", name: "my input" },
          { id: "b", name: "b" },
        ],
      }),
    ).toContain("is not valid");
    expect(issueOf({ mode: "match" })).toBe("merge: Enter the field to match the items on.");
    expect(issueOf({ mode: "choose", choose: "c" })).toBe(
      "merge: There is no input named c to pass through.",
    );
  });

  test("its inputs and output shape follow the settings", () => {
    const config = coreConfigSchemas.merge.parse({});
    expect(inputHandlesOf("merge", {})).toEqual([
      { id: "input_1", label: "input_1" },
      { id: "input_2", label: "input_2" },
    ]);
    expect(inputHandlesOf("set", {})).toEqual([]);
    expect(nodeOf("merge")?.outputShape({ mode: "object" })?.fields).toHaveProperty("input_1");
    const shapes = {
      input_1: out.list(out.object({ id: out.number(), total: out.number() })),
      input_2: out.object({ id: out.number(), name: out.string() }),
    };
    expect(mergeOutputShape(config, shapes).items?.fields).toHaveProperty("name");
    const nested = mergeOutputShape({ ...config, mode: "match", clash: "nest" }, shapes);
    expect(nested.items?.fields?.input_1?.fields).toHaveProperty("total");
    expect(
      mergeOutputShape({ ...config, mode: "choose", choose: "input_2" }, shapes).fields,
    ).toHaveProperty("name");
  });

  test("a node test merges the values it is given", async () => {
    const graph = twoInputs([1], [2], { mode: "object" });
    const result = await runSingleNode({
      graph,
      nodeId: "merge",
      scope: { trigger: null, nodes: { left: ["sample"] }, loop: null },
      secrets: {},
      host,
      limits: defaultLimits,
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ a: ["sample"], b: null });
  });
});
