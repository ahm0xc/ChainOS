import { describe, expect, test } from "bun:test";

import { z } from "zod";

import { executeWorkflow } from "../execute.ts";
import type { GraphEdge, GraphNode, JsonValue, WorkflowGraph } from "../graph.ts";
import { runSingleNode } from "../run-single-node.ts";
import { nextRunsOf, pollIntervalOf, pollScheduleOf } from "../schedule.ts";
import { defaultLimits } from "../types.ts";
import type { EngineHost } from "../types.ts";
import { validateGraph } from "../validate.ts";
import { definePlugin } from "./contract.ts";
import { corePlugin } from "./core/index.ts";
import { out } from "./output.ts";
import { createRegistry, defaultPollMinutes } from "./registry.ts";

const inboxPlugin = definePlugin({
  id: "inbox",
  name: "Inbox",
  description: "A plugin used only by these tests.",
  icon: "Flask",
  hosts: [],
  triggers: {
    newMessage: {
      kind: "poll",
      label: "New Message",
      description: "Starts a run for each new message.",
      keyPrefix: "new_message",
      config: z.object({ folder: z.string().default("INBOX") }),
      fields: [{ kind: "text", name: "folder", label: "Folder" }],
      output: out.object({ id: out.number(), subject: out.string() }),
      sample: { id: 7, subject: "Hello" },
      poll: async ({ state, limit }) => {
        const last = typeof state === "number" ? state : 0;
        const items = [last + 1, last + 2].slice(0, limit).map((id) => ({ id, subject: `#${id}` }));
        return { items, state: items.at(-1)?.id ?? last };
      },
    },
    slowMessage: {
      kind: "poll",
      label: "Slow Message",
      description: "Checks on its own interval.",
      keyPrefix: "slow_message",
      config: z.object({ minutes: z.number().default(30) }),
      fields: [],
      everyMinutes: (config) => config.minutes,
      poll: async () => ({ items: [], state: null }),
    },
  },
});

const registry = createRegistry([corePlugin, inboxPlugin]);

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

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function edge(source: string, target: string): GraphEdge {
  return { id: `${source}:out:${target}`, source, sourceHandle: "out", target };
}

const graph: WorkflowGraph = {
  nodes: [
    node("mail", "inbox.newMessage"),
    node("shape", "set", { fields: [{ key: "title", value: "Re: {{ trigger.subject }}" }] }),
  ],
  edges: [edge("mail", "shape")],
};

describe("poll triggers", () => {
  test("the registry exposes the poll spec and its interval", () => {
    const definition = registry.nodeOf("inbox.newMessage");
    expect(definition?.isTrigger).toBe(true);
    expect(definition?.trigger?.kind).toBe("poll");
    expect(definition?.trigger?.poll?.poll).toBeFunction();
    expect(definition?.trigger?.webhook).toBeNull();
    expect(definition?.pollMinutes({})).toBe(defaultPollMinutes);
    expect(registry.nodeOf("inbox.slowMessage")?.pollMinutes({ minutes: 45 })).toBe(45);
    expect(registry.nodeOf("inbox.slowMessage")?.pollMinutes({ minutes: 0 })).toBe(1);
    expect(registry.nodeOf("inbox.slowMessage")?.pollMinutes({ minutes: "x" })).toBe(30);
    expect(registry.nodeOf("manual_trigger")?.pollMinutes({})).toBeNull();
    expect(registry.nodeOf("webhook_trigger")?.trigger?.poll).toBeNull();
  });

  test("pollNodesOf finds only poll triggers", () => {
    const mixed = { nodes: [...graph.nodes, node("start", "manual_trigger")], edges: graph.edges };
    expect(registry.pollNodesOf(mixed).map((item) => item.id)).toEqual(["mail"]);
    expect(registry.webhookNodesOf(mixed)).toEqual([]);
  });

  test("a poll-triggered graph is valid", () => {
    expect(validateGraph(graph, registry)).toEqual([]);
  });

  test("the polled item is the trigger output", async () => {
    const result = await executeWorkflow({
      graph,
      triggerNodeId: "mail",
      triggerPayload: { id: 3, subject: "Invoice" },
      secrets: {},
      installedPlugins: {},
      registry,
      host,
      limits: defaultLimits,
      onStep: () => {},
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ title: "Re: Invoice" });
  });

  test("testing the trigger node returns the payload it is given", async () => {
    const sample = registry.sampleOutputOf("inbox.newMessage", {});
    expect(sample).toEqual({ id: 7, subject: "Hello" });
    const result = await runSingleNode({
      graph,
      nodeId: "mail",
      scope: { trigger: sample, nodes: {}, loop: null },
      secrets: {},
      registry,
      host,
      limits: defaultLimits,
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual(sample);
  });
});

describe("pollScheduleOf", () => {
  test("rounds down to an interval that divides the hour or the day", () => {
    expect(pollScheduleOf(1)).toEqual({ cron: "* * * * *", timezone: "UTC" });
    expect(pollScheduleOf(5)).toEqual({ cron: "*/5 * * * *", timezone: "UTC" });
    expect(pollScheduleOf(7)).toEqual({ cron: "*/6 * * * *", timezone: "UTC" });
    expect(pollScheduleOf(45)).toEqual({ cron: "*/30 * * * *", timezone: "UTC" });
    expect(pollScheduleOf(60)).toEqual({ cron: "0 * * * *", timezone: "UTC" });
    expect(pollScheduleOf(300)).toEqual({ cron: "0 */4 * * *", timezone: "UTC" });
    expect(pollScheduleOf(5000)).toEqual({ cron: "0 0 * * *", timezone: "UTC" });
    expect([0, 7, 59, 90, 300, 5000].map(pollIntervalOf)).toEqual([1, 6, 30, 60, 240, 1440]);
  });

  test("its runs are evenly spaced", () => {
    const [first, second] = nextRunsOf(pollScheduleOf(5), new Date("2026-01-01T00:02:00Z"), 2);
    expect(first?.toISOString()).toBe("2026-01-01T00:05:00.000Z");
    expect(second?.toISOString()).toBe("2026-01-01T00:10:00.000Z");
  });
});
