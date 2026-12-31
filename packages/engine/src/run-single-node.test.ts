import { describe, expect, test } from "bun:test";

import { z } from "zod";

import type { GraphNode, JsonValue, NodeType, WorkflowGraph } from "./graph.ts";
import { definePlugin } from "./plugins/contract.ts";
import { corePlugin } from "./plugins/core/index.ts";
import { createRegistry } from "./plugins/registry.ts";
import { runSingleNode } from "./run-single-node.ts";
import { dayIn } from "./schedule.ts";
import { defaultLimits } from "./types.ts";
import type { EngineHost, NodeTestScope } from "./types.ts";

function node(
  id: string,
  type: NodeType,
  config: Record<string, JsonValue> = {},
  onError: "stop" | "continue" = "stop",
): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError };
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

function runNode(
  nodes: GraphNode[],
  nodeId: string,
  scope: Partial<NodeTestScope> = {},
  extra: { secrets?: Record<string, string>; signal?: AbortSignal; timezone?: string } = {},
) {
  const graph: WorkflowGraph = { nodes: [node("start", "manual_trigger"), ...nodes], edges: [] };
  return runSingleNode({
    graph,
    nodeId,
    scope: { trigger: null, nodes: {}, loop: null, ...scope },
    secrets: extra.secrets ?? {},
    host,
    limits: defaultLimits,
    signal: extra.signal,
    timezone: extra.timezone,
  });
}

describe("runSingleNode", () => {
  test("reads trigger and earlier node outputs from the scope", async () => {
    const result = await runNode(
      [
        node("shape", "set", {
          fields: [
            { key: "email", value: "{{ trigger.user.email }}" },
            { key: "total", value: "{{ nodes.http_1.body.items.length }}" },
          ],
        }),
      ],
      "shape",
      {
        trigger: { user: { email: "ada@example.com" } },
        nodes: { http_1: { body: { items: [1, 2, 3] } } },
      },
    );
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ email: "ada@example.com", total: 3 });
    expect(result.handles).toEqual(["out"]);
    expect(result.error).toBeNull();
    expect(result.input).toMatchObject({ fields: { email: "ada@example.com", total: 3 } });
    expect(result.finishedAt).toBeGreaterThanOrEqual(result.startedAt);
  });

  test("runs a code node against the scope", async () => {
    const result = await runNode(
      [node("js", "code", { code: "return nodes.prev.n * 2 + trigger.add" })],
      "js",
      { trigger: { add: 1 }, nodes: { prev: { n: 5 } } },
    );
    expect(result.status).toBe("success");
    expect(result.output).toBe(11);
  });

  test("exposes loop.item and loop.index", async () => {
    const result = await runNode(
      [
        node("row", "set", {
          fields: [
            { key: "name", value: "{{ loop.item.name }}" },
            { key: "index", value: "{{ loop.index }}" },
          ],
        }),
      ],
      "row",
      { loop: { item: { name: "Ada" }, index: 2 } },
    );
    expect(result.output).toEqual({ name: "Ada", index: 2 });
  });

  test("an if node reports the branch it takes", async () => {
    const taken = await runNode(
      [node("check", "if", { condition: "{{ trigger.amount > 10 }}" })],
      "check",
      { trigger: { amount: 20 } },
    );
    expect(taken.status).toBe("success");
    expect(taken.handles).toEqual(["true"]);
    const other = await runNode(
      [node("check", "if", { condition: "{{ trigger.amount > 10 }}" })],
      "check",
      { trigger: { amount: 1 } },
    );
    expect(other.handles).toEqual(["false"]);
  });

  test("a trigger node returns the scope's trigger value", async () => {
    const result = await runNode([], "start", { trigger: { hello: "world" } });
    expect(result).toMatchObject({
      status: "success",
      input: null,
      output: { hello: "world" },
      handles: ["out"],
      error: null,
    });
  });

  test("a loop node resolves its items without running the body", async () => {
    const result = await runNode([node("each", "loop", { items: "{{ trigger.rows }}" })], "each", {
      trigger: { rows: [1, 2, 3] },
    });
    expect(result).toMatchObject({
      status: "success",
      input: { items: [1, 2, 3] },
      output: [1, 2, 3],
      handles: ["done"],
    });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain("nodes inside the loop did not run");
  });

  test("a batched loop node shows its batches and an until loop shows nothing", async () => {
    const batched = await runNode(
      [node("each", "loop", { items: "{{ [1, 2, 3] }}", batchSize: "2" })],
      "each",
    );
    expect(batched).toMatchObject({
      input: { items: [1, 2, 3], batchSize: 2 },
      output: [[1, 2], [3]],
    });
    const until = await runNode(
      [node("poll", "loop", { mode: "until", until: "{{ true }}", maxPasses: "3" })],
      "poll",
    );
    expect(until).toMatchObject({ input: { until: "{{ true }}", maxPasses: 3 }, output: [] });
  });

  test("loop.items is the single item when the scope leaves it out", async () => {
    const result = await runNode(
      [node("row", "set", { fields: [{ key: "items", value: "{{ loop.items }}" }] })],
      "row",
      { loop: { item: "a", index: 0 } },
    );
    expect(result.output).toEqual({ items: ["a"] });
  });

  test("an if node with conditions and a switch node with rules report their branch", async () => {
    const conditions = [
      { id: "a", left: "{{ trigger.amount }}", type: "number", operator: "gt", right: "10" },
    ];
    const check = await runNode(
      [node("check", "if", { mode: "conditions", conditions })],
      "check",
      {
        trigger: { amount: 20 },
      },
    );
    expect(check.handles).toEqual(["true"]);
    const route = await runNode(
      [node("route", "switch", { mode: "rules", rules: [{ id: "big", conditions }] })],
      "route",
      { trigger: { amount: 2 } },
    );
    expect(route.handles).toEqual(["default"]);
  });

  test("other nodes report no warnings", async () => {
    const result = await runNode([node("js", "code", { code: "return 1" })], "js");
    expect(result.warnings).toEqual([]);
  });

  test("a loop node over something that is not a list fails like a real run", async () => {
    const result = await runNode([node("each", "loop", { items: "{{ trigger }}" })], "each", {
      trigger: { not: "a list" },
    });
    expect(result.status).toBe("error");
    expect(result.error).toBe("Items must be a list, for example {{ nodes.http_1.body.items }}.");
    expect(result.input).toEqual({ items: { not: "a list" } });
  });

  test("a failing node reports its error even when set to continue", async () => {
    const result = await runNode(
      [node("js", "code", { code: 'throw new Error("boom")' }, "continue")],
      "js",
    );
    expect(result).toMatchObject({ status: "error", output: null, handles: [], error: "boom" });
  });

  test("secrets are redacted from input, output and errors", async () => {
    const secrets = { API_KEY: "sk-live-123456" };
    const ok = await runNode(
      [node("shape", "set", { fields: [{ key: "auth", value: "Bearer {{ secrets.API_KEY }}" }] })],
      "shape",
      {},
      { secrets },
    );
    expect(ok.output).toEqual({ auth: "Bearer [secret]" });
    expect(JSON.stringify(ok.input)).not.toContain("sk-live-123456");
    const failed = await runNode(
      [node("js", "code", { code: 'throw new Error("denied for " + secrets.API_KEY)' })],
      "js",
      {},
      { secrets },
    );
    expect(failed.error).toBe("denied for [secret]");
  });

  test("a missing node id returns an error", async () => {
    const result = await runNode([], "nope");
    expect(result).toMatchObject({
      status: "error",
      handles: [],
      error: "This node is no longer in the workflow.",
    });
  });

  test("a node type that is not available returns an error", async () => {
    const result = await runNode([node("odd", "nope.missing")], "odd");
    expect(result.status).toBe("error");
    expect(result.error).toBe("odd is a nope.missing node, which is not available in this app.");
  });

  test("an aborted signal cancels the test", async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await runNode(
      [node("js", "code", { code: "return 1" })],
      "js",
      {},
      { signal: controller.signal },
    );
    expect(result.status).toBe("canceled");
  });

  test("an abort ends the test even when the node ignores the signal", async () => {
    let finishNode: () => void = () => undefined;
    const stallPlugin = definePlugin({
      id: "stall",
      name: "Stall",
      description: "A plugin used only by this test.",
      icon: "Flask",
      hosts: [],
      installs: {},
      actions: {
        wait: {
          label: "Wait",
          description: "Wait until the test lets it go, ignoring the abort signal.",
          keyPrefix: "wait",
          config: z.object({}),
          fields: [],
          run: () =>
            new Promise((_resolve, reject) => {
              finishNode = () => reject(new Error("finished late"));
            }),
        },
      },
    });
    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", onRejection);
    try {
      const controller = new AbortController();
      const pending = runSingleNode({
        graph: { nodes: [node("slow", "stall.wait")], edges: [] },
        nodeId: "slow",
        scope: { trigger: null, nodes: {}, loop: null },
        secrets: {},
        registry: createRegistry([corePlugin, stallPlugin]),
        host,
        limits: defaultLimits,
        signal: controller.signal,
      });
      setTimeout(() => controller.abort(), 10);
      const result = await pending;
      expect(result.status).toBe("canceled");
      finishNode();
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(rejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", onRejection);
    }
  });

  test("date helpers use today's day", async () => {
    const result = await runNode([node("js", "code", { code: "return today()" })], "js");
    expect(result.output).toBe(new Date().toISOString().slice(0, 10));
  });

  test("date helpers use the day in the project's time zone", async () => {
    const dayOf = async (timezone: string) => {
      const now = new Date();
      const result = await runNode(
        [node("js", "code", { code: "return today()" })],
        "js",
        {},
        { timezone },
      );
      return [result.output, dayIn(now, timezone)];
    };
    const [east, eastDay] = await dayOf("Pacific/Kiritimati");
    const [west, westDay] = await dayOf("Etc/GMT+12");
    expect(east).toBe(eastDay);
    expect(west).toBe(westDay);
    expect(east).not.toBe(west);
  });

  test("a schedule's own time zone wins over the project's", async () => {
    const result = await runSingleNode({
      graph: {
        nodes: [node("start", "schedule_trigger"), node("js", "code", { code: "return today()" })],
        edges: [],
      },
      nodeId: "js",
      scope: {
        trigger: { scheduledAt: "2026-03-01T23:30:00.000Z", timezone: "Asia/Tokyo" },
        nodes: {},
        loop: null,
      },
      secrets: {},
      host,
      limits: defaultLimits,
      timezone: "America/New_York",
    });
    expect(result.output).toBe("2026-03-02");
  });

  test("Date & Time without a time zone uses the project's", async () => {
    const result = await runNode(
      [node("when", "date_time", { date: "2026-01-15 09:00", timezone: "" })],
      "when",
      {},
      { timezone: "Europe/Berlin" },
    );
    expect(result.output).toBe("2026-01-15T09:00:00.000+01:00");
  });
});
