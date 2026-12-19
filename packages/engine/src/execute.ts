import { defaultHandle } from "./graph.ts";
import type { GraphEdge, GraphNode, JsonValue } from "./graph.ts";
import { createNodeRunner, isCoreLoop, messageOf, todayOf } from "./node-runner.ts";
import type { NodeResult } from "./plugins/contract.ts";
import { registry as builtInRegistry } from "./plugins/registry.ts";
import type { ExecuteOptions, ExecuteResult, StepRecord } from "./types.ts";
import { hasCycle } from "./validate.ts";

const canceled = Symbol("canceled");
const abortedByFailure = Symbol("abortedByFailure");

type NodeFailure = Error & { nodeId: string; isNodeFailure: true };

function nodeFailure(message: string, nodeId: string): NodeFailure {
  return Object.assign(new Error(message), { nodeId, isNodeFailure: true as const });
}

function isNodeFailure(error: unknown): error is NodeFailure {
  return error instanceof Error && "isNodeFailure" in error;
}

function failed(message: string, nodeId: string | null, output: JsonValue = null): ExecuteResult {
  return { status: "error", output, error: { message, nodeId } };
}

function compareNodes(a: GraphNode, b: GraphNode) {
  return a.position.x - b.position.x || a.position.y - b.position.y || a.id.localeCompare(b.id);
}

function createSemaphore(limit: number) {
  const cap = Math.max(1, limit);
  let active = 0;
  const queue: (() => void)[] = [];
  async function run<T>(fn: () => Promise<T>): Promise<T> {
    if (active >= cap) {
      await new Promise<void>((resolve) => queue.push(resolve));
    } else {
      active++;
    }
    try {
      return await fn();
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  }
  return { run };
}

function createRunSignal(external?: AbortSignal) {
  const failureAbort = new AbortController();
  const combined = new AbortController();
  if (external?.aborted) combined.abort(external.reason);
  const onExternal = () => combined.abort(external?.reason);
  const onFailure = () => combined.abort(failureAbort.signal.reason);
  external?.addEventListener("abort", onExternal, { once: true });
  failureAbort.signal.addEventListener("abort", onFailure, { once: true });
  function dispose() {
    external?.removeEventListener("abort", onExternal);
    failureAbort.signal.removeEventListener("abort", onFailure);
  }
  return { signal: combined.signal, failureAbort, dispose };
}

export async function executeWorkflow(options: ExecuteOptions): Promise<ExecuteResult> {
  const { graph, limits, host } = options;
  const registry = options.registry ?? builtInRegistry;
  const installedPlugins = options.installedPlugins ?? {};

  if (hasCycle(graph)) {
    return failed("The workflow has a cycle. Use a Loop node to repeat steps.", null);
  }
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const trigger = nodeById.get(options.triggerNodeId);
  if (!trigger || !registry.isTriggerType(trigger.type)) {
    return failed("The trigger this run started from is no longer in the workflow.", null);
  }

  const { signal, failureAbort, dispose: disposeSignal } = createRunSignal(options.signal);
  const semaphore = createSemaphore(limits.maxConcurrentNodes);

  const today = todayOf(trigger.type, options.triggerPayload);

  const outgoing = new Map<string, GraphEdge[]>();
  const incoming = new Map<string, GraphEdge[]>();
  for (const edge of graph.edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) continue;
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge]);
    incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge]);
  }

  function reach(start: string[]) {
    const seen = new Set<string>();
    const stack = [...start];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const edge of outgoing.get(id) ?? []) stack.push(edge.target);
    }
    return seen;
  }

  function eachTargets(loopId: string) {
    return (outgoing.get(loopId) ?? [])
      .filter((edge) => edge.sourceHandle === "each")
      .map((edge) => edge.target);
  }

  const bodies = new Map<string, Set<string>>();

  function bodyOf(loopId: string) {
    let body = bodies.get(loopId);
    if (!body) {
      body = reach(eachTargets(loopId));
      bodies.set(loopId, body);
    }
    return body;
  }

  function ownNodes(members: Set<string>) {
    const own = new Set(members);
    for (const id of members) {
      if (nodeById.get(id)?.type !== "loop") continue;
      for (const inner of bodyOf(id)) own.delete(inner);
    }
    return own;
  }

  function ordered(own: Set<string>) {
    const waiting = new Map<string, number>();
    for (const id of own) {
      waiting.set(id, (incoming.get(id) ?? []).filter((edge) => own.has(edge.source)).length);
    }
    const order: GraphNode[] = [];
    const ready = [...own].filter((id) => waiting.get(id) === 0).map((id) => nodeById.get(id)!);
    while (ready.length > 0) {
      ready.sort(compareNodes);
      const node = ready.shift()!;
      order.push(node);
      for (const edge of outgoing.get(node.id) ?? []) {
        if (!own.has(edge.target)) continue;
        const left = (waiting.get(edge.target) ?? 0) - 1;
        waiting.set(edge.target, left);
        if (left === 0) ready.push(nodeById.get(edge.target)!);
      }
    }
    return order;
  }

  const runner = createNodeRunner({
    registry,
    triggerPayload: options.triggerPayload,
    nodes: {},
    secrets: options.secrets,
    installedPlugins,
    host,
    limits,
    signal,
    today,
  });
  const { redactor } = runner;
  let lastOutput: JsonValue = null;
  let seq = 0;
  let recorded = 0;
  let emitQueue = Promise.resolve();

  function setNodeOutput(key: string, value: JsonValue) {
    runner.setNodeOutput(key, value);
    lastOutput = value;
  }

  function emit(step: StepRecord) {
    const run = emitQueue.then(async () => {
      if (step.status !== "error" && recorded >= limits.maxRecordedSteps) return;
      recorded++;
      await options.onStep({
        ...step,
        input: redactor.json(step.input),
        output: redactor.json(step.output),
        error: step.error === null ? null : redactor.text(step.error),
      });
    });
    emitQueue = run.catch(() => undefined);
    return run;
  }

  async function runLoop(
    node: GraphNode,
    loopValue: JsonValue,
    setInput: (input: JsonValue) => void,
  ): Promise<NodeResult> {
    const items = await runner.loopItemsOf(node, loopValue, setInput);
    const body = bodyOf(node.id);
    const entries = new Set(eachTargets(node.id));
    const results: JsonValue[] = [];
    for (const [index, item] of items.entries()) {
      if (options.signal?.aborted) throw canceled;
      if (failureAbort.signal.aborted) throw abortedByFailure;
      results.push(body.size > 0 ? await runRegion(body, entries, { item, index }) : item);
    }
    return { output: results, handles: ["done"] };
  }

  function throwIfAborted() {
    if (options.signal?.aborted) throw canceled;
    if (failureAbort.signal.aborted) throw abortedByFailure;
  }

  async function executeNode(node: GraphNode, loopValue: JsonValue) {
    throwIfAborted();
    options.onNodeStart?.(node.id);
    const startedAt = Date.now();
    const stepSeq = seq++;
    let input: JsonValue = null;
    const setInput = (value: JsonValue) => {
      input = value;
    };
    try {
      const definition = runner.definitionOf(node);
      const result = isCoreLoop(node, definition)
        ? await runLoop(node, loopValue, setInput)
        : await runner.runDefinition(node, definition, loopValue, setInput);
      setNodeOutput(node.key, result.output);
      await emit({
        nodeId: node.id,
        seq: stepSeq,
        status: "success",
        input,
        output: result.output,
        error: null,
        startedAt,
        finishedAt: Date.now(),
      });
      throwIfAborted();
      return { handles: result.handles ?? [defaultHandle], output: result.output };
    } catch (error) {
      if (isNodeFailure(error)) throw error;
      if (options.signal?.aborted || error === canceled) throw canceled;
      if (failureAbort.signal.aborted || error === abortedByFailure) throw abortedByFailure;
      const message = redactor.text(messageOf(error));
      const output: JsonValue = node.onError === "continue" ? { error: message } : null;
      await emit({
        nodeId: node.id,
        seq: stepSeq,
        status: "error",
        input,
        output,
        error: message,
        startedAt,
        finishedAt: Date.now(),
      });
      if (node.onError !== "continue") throw nodeFailure(message, node.id);
      setNodeOutput(node.key, output);
      return { handles: [defaultHandle], output };
    } finally {
      options.onNodeEnd?.(node.id);
    }
  }

  function runNode(node: GraphNode, loopValue: JsonValue) {
    const definition = registry.nodeOf(node.type);
    if (definition && isCoreLoop(node, definition)) {
      return executeNode(node, loopValue);
    }
    return semaphore.run(() => executeNode(node, loopValue));
  }

  async function runRegion(
    members: Set<string>,
    entries: Set<string>,
    loopValue: JsonValue,
  ): Promise<JsonValue> {
    throwIfAborted();
    const own = ownNodes(members);
    if (own.size === 0) return null;

    const topoOrder = ordered(own);
    const waiting = new Map<string, number>();
    for (const id of own) {
      waiting.set(id, (incoming.get(id) ?? []).filter((edge) => own.has(edge.source)).length);
    }
    const activated = new Set<string>(entries);
    const executed = new Map<string, JsonValue>();

    return new Promise<JsonValue>((resolve, reject) => {
      let inFlight = 0;
      let settled = false;
      let failure: unknown = null;

      function finishIfIdle() {
        if (settled || inFlight > 0) return;
        settled = true;
        if (options.signal?.aborted) {
          reject(canceled);
          return;
        }
        if (failure !== null) {
          reject(failure);
          return;
        }
        if (failureAbort.signal.aborted) {
          reject(abortedByFailure);
          return;
        }
        let regionOutput: JsonValue = null;
        for (const node of topoOrder) {
          if (executed.has(node.id)) regionOutput = executed.get(node.id) ?? null;
        }
        resolve(regionOutput);
      }

      function recordFailure(error: unknown) {
        if (error === canceled || options.signal?.aborted) {
          failure = canceled;
        } else if (error === abortedByFailure) {
          if (failure === null) failure = error;
        } else {
          if (failure === null || failure === abortedByFailure) failure = error;
          if (!failureAbort.signal.aborted) failureAbort.abort(error);
        }
      }

      function propagate(nodeId: string, handles: string[]) {
        if (failure !== null || options.signal?.aborted || failureAbort.signal.aborted) return;
        const readyToRun: GraphNode[] = [];
        const toSkip: string[] = [];
        for (const edge of outgoing.get(nodeId) ?? []) {
          if (!own.has(edge.target)) continue;
          if (handles.includes(edge.sourceHandle)) activated.add(edge.target);
          const left = (waiting.get(edge.target) ?? 0) - 1;
          waiting.set(edge.target, left);
          if (left === 0) {
            if (activated.has(edge.target)) readyToRun.push(nodeById.get(edge.target)!);
            else toSkip.push(edge.target);
          }
        }
        for (const skippedId of toSkip) propagate(skippedId, []);
        readyToRun.sort(compareNodes);
        for (const next of readyToRun) launch(next);
      }

      function launch(node: GraphNode) {
        if (failure !== null || options.signal?.aborted || failureAbort.signal.aborted) return;
        inFlight++;
        void (async () => {
          try {
            const { handles, output } = await runNode(node, loopValue);
            executed.set(node.id, output);
            propagate(node.id, handles);
          } catch (error) {
            recordFailure(error);
          } finally {
            inFlight--;
            finishIfIdle();
          }
        })();
      }

      const initialReady: GraphNode[] = [];
      const initialSkipped: string[] = [];
      for (const id of own) {
        if (waiting.get(id) !== 0) continue;
        if (activated.has(id)) initialReady.push(nodeById.get(id)!);
        else initialSkipped.push(id);
      }
      for (const skippedId of initialSkipped) propagate(skippedId, []);
      initialReady.sort(compareNodes);
      for (const node of initialReady) launch(node);
      finishIfIdle();
    });
  }

  try {
    const output = await runRegion(reach([trigger.id]), new Set([trigger.id]), null);
    return { status: "success", output, error: null };
  } catch (error) {
    if (error === canceled || options.signal?.aborted) {
      return { status: "canceled", output: lastOutput, error: null };
    }
    const resolved = error === abortedByFailure ? failureAbort.signal.reason : error;
    if (isNodeFailure(resolved)) return failed(resolved.message, resolved.nodeId, lastOutput);
    return failed(redactor.text(messageOf(resolved)), null, lastOutput);
  } finally {
    disposeSignal();
    await runner.dispose();
  }
}
