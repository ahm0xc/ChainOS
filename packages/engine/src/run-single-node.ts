import { defaultHandle } from "./graph.ts";
import type { JsonValue } from "./graph.ts";
import { createNodeRunner, isCoreLoop, messageOf, todayOf } from "./node-runner.ts";
import type { NodeResult } from "./plugins/contract.ts";
import { registry as builtInRegistry } from "./plugins/registry.ts";
import type { NodeTestOptions, NodeTestResult } from "./types.ts";

export async function runSingleNode(options: NodeTestOptions): Promise<NodeTestResult> {
  const { graph, scope, signal } = options;
  const registry = options.registry ?? builtInRegistry;
  const startedAt = Date.now();

  function finish(result: Omit<NodeTestResult, "startedAt" | "finishedAt">): NodeTestResult {
    return { ...result, startedAt, finishedAt: Date.now() };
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
  const runner = createNodeRunner({
    registry,
    triggerPayload: scope.trigger,
    nodes: { ...scope.nodes },
    secrets: options.secrets,
    installedPlugins: options.installedPlugins ?? {},
    host: options.host,
    limits: options.limits,
    signal,
    today: todayOf(triggerType, scope.trigger),
  });
  const { redactor } = runner;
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
    const result: NodeResult = isCoreLoop(node, definition)
      ? { output: await runner.loopItemsOf(node, scope.loop, setInput), handles: ["done"] }
      : await runner.runDefinition(node, definition, scope.loop, setInput);
    if (signal?.aborted) return canceled();
    return finish({
      status: "success",
      input: redactor.json(input),
      output: redactor.json(result.output),
      handles: result.handles ?? [defaultHandle],
      error: null,
    });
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
