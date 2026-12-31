import { defaultHandle } from "./graph.ts";
import type { JsonValue, WorkflowGraph } from "./graph.ts";
import {
  createNodeRunner,
  isCoreLoop,
  loopPassesOf,
  messageOf,
  timeZoneOf,
  todayOf,
} from "./node-runner.ts";
import type { NodeInput, NodeResult } from "./plugins/contract.ts";
import { registry as builtInRegistry } from "./plugins/registry.ts";
import { createNodeTools } from "./tools.ts";
import type { LoopPlan, NodeTestOptions, NodeTestResult } from "./types.ts";

const loopItemsWarning =
  "The output is what the loop goes through: its items, its batches when the batch size is above 1, or nothing for a loop that repeats until a condition is true. The nodes inside the loop did not run. In a real run the loop's output is the list of what each pass returned.";

function loopPreviewOf(plan: LoopPlan): JsonValue {
  if (plan.mode === "until") return [];
  return plan.batchSize > 1 ? (loopPassesOf(plan) ?? []).map((pass) => pass.items) : plan.items;
}

// A node test has no run behind it, so an input counts as arrived when the scope holds a value for the node it comes from.
function testInputsOf(
  graph: WorkflowGraph,
  nodeId: string,
  known: Record<string, JsonValue>,
  trigger: JsonValue,
  isTrigger: (type: string) => boolean,
): NodeInput[] {
  return graph.edges.flatMap((edge) => {
    const source = graph.nodes.find((candidate) => candidate.id === edge.source);
    if (edge.target !== nodeId || !source) return [];
    const output = isTrigger(source.type) ? trigger : known[source.key];
    return [
      {
        handle: edge.targetHandle ?? null,
        nodeId: source.id,
        nodeKey: source.key,
        status: output === undefined ? ("skipped" as const) : ("arrived" as const),
        output: output ?? null,
      },
    ];
  });
}

function untilAborted<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    if (signal.aborted) return onAbort();
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function runSingleNode(options: NodeTestOptions): Promise<NodeTestResult> {
  const { graph, scope, signal } = options;
  const registry = options.registry ?? builtInRegistry;
  const startedAt = Date.now();

  function finish(
    result: Omit<NodeTestResult, "startedAt" | "finishedAt" | "warnings">,
    warnings: string[] = [],
  ): NodeTestResult {
    return { ...result, warnings, startedAt, finishedAt: Date.now() };
  }

  const node = graph.nodes.find((candidate) => candidate.id === options.nodeId);
  if (!node) {
    return finish({
      status: "error",
      input: null,
      output: null,
      handles: [],
      error: "This node is no longer in the workflow.",
    });
  }

  const triggerType = registry.isTriggerType(node.type)
    ? node.type
    : (registry.triggerNodesOf(graph)[0]?.type ?? "");
  const timezone = timeZoneOf(options.timezone);
  const runner = createNodeRunner({
    registry,
    triggerPayload: scope.trigger,
    nodes: { ...scope.nodes },
    secrets: options.secrets,
    installedPlugins: options.installedPlugins ?? {},
    host: options.host,
    limits: options.limits,
    signal,
    today: todayOf(triggerType, scope.trigger, timezone),
    timezone,
    run: options.run ?? { id: "", resumeUrl: "", resumeFormUrl: "" },
    workflowId: options.workflowId,
    deadline: options.deadline,
  });
  const { redactor } = runner;
  const loopValue = scope.loop
    ? { ...scope.loop, items: scope.loop.items ?? [scope.loop.item] }
    : null;
  let input: JsonValue = null;
  const setInput = (value: JsonValue) => {
    input = value;
  };
  const canceled = () =>
    finish({
      status: "canceled",
      input: redactor.json(input),
      output: null,
      handles: [],
      error: null,
    });

  try {
    if (signal?.aborted) return canceled();
    const definition = runner.definitionOf(node);
    const loop = isCoreLoop(node, definition);
    const tools = createNodeTools({
      graph,
      node,
      definition,
      registry,
      call: async (tool, args) => {
        try {
          const toolDefinition = runner.definitionOf(tool);
          const { output } = await runner.runDefinition(
            tool,
            toolDefinition,
            loopValue,
            () => undefined,
            { toolArgs: args },
          );
          runner.setNodeOutput(tool.key, output);
          return { output: redactor.json(output), error: null };
        } catch (error) {
          if (signal?.aborted) throw error;
          return { output: null, error: redactor.text(messageOf(error)) };
        }
      },
    });
    const result: NodeResult = await untilAborted(
      loop
        ? runner
            .loopPlanOf(node, loopValue, setInput)
            .then((plan) => ({ output: loopPreviewOf(plan), handles: ["done"] }))
        : runner.runDefinition(node, definition, loopValue, setInput, {
            tools,
            inputs: definition.inputs
              ? testInputsOf(graph, node.id, scope.nodes, scope.trigger, registry.isTriggerType)
              : [],
          }),
      signal,
    );
    if (signal?.aborted) return canceled();
    return finish(
      {
        status: "success",
        input: redactor.json(input),
        output: redactor.json(result.output),
        handles: result.handles ?? [defaultHandle],
        error: null,
      },
      loop ? [loopItemsWarning] : [],
    );
  } catch (error) {
    if (signal?.aborted) return canceled();
    return finish({
      status: "error",
      input: redactor.json(input),
      output: null,
      handles: [],
      error: redactor.text(messageOf(error)),
    });
  } finally {
    await runner.dispose();
  }
}
