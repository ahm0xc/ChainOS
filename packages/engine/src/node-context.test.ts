import { expect, test } from "bun:test";

import { z } from "zod";

import { executeWorkflow } from "./execute.ts";
import type { WorkflowGraph } from "./graph.ts";
import { definePlugin } from "./plugins/contract.ts";
import { corePlugin } from "./plugins/core/index.ts";
import { createRegistry } from "./plugins/registry.ts";
import { runSingleNode } from "./run-single-node.ts";
import { defaultLimits } from "./types.ts";
import type { EngineHost } from "./types.ts";

const probe = definePlugin({
  id: "probe",
  name: "Probe",
  description: "Reports what a node is given.",
  icon: "Database",
  hosts: [],
  actions: {
    context: {
      label: "Context",
      description: "Returns the run's details.",
      keyPrefix: "probe",
      config: z.object({}),
      fields: [],
      run: async ({ workflowId, deadline }) => ({
        output: { workflowId: workflowId ?? null, deadline: deadline ?? null },
      }),
    },
  },
});

const registry = createRegistry([corePlugin, probe]);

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

const position = { x: 0, y: 0 };
const graph: WorkflowGraph = {
  nodes: [
    { id: "start", type: "manual_trigger", key: "start", position, config: {}, onError: "stop" },
    { id: "probe", type: "probe.context", key: "probe", position, config: {}, onError: "stop" },
  ],
  edges: [{ id: "e", source: "start", sourceHandle: "out", target: "probe" }],
};

const options = {
  graph,
  secrets: {},
  host,
  registry,
  limits: defaultLimits,
  workflowId: "workflow_1",
  deadline: 1234,
};

test("a node is told its workflow and when the run is stopped", async () => {
  const run = await executeWorkflow({
    ...options,
    triggerNodeId: "start",
    triggerPayload: null,
    onStep: () => undefined,
  });
  const tested = await runSingleNode({
    ...options,
    nodeId: "probe",
    scope: { trigger: null, nodes: {}, loop: null },
  });
  const expected = { workflowId: "workflow_1", deadline: 1234 };
  expect(run.output).toEqual(expected);
  expect(tested.output).toEqual(expected);
});
