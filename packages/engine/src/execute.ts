import { z } from "zod";

import { resolveDeep, resolveTemplate } from "./expressions.ts";
import { defaultHandle } from "./graph.ts";
import type { GraphEdge, GraphNode, JsonValue } from "./graph.ts";
import { createPluginContext } from "./plugins/context.ts";
import type { InstallValues, NodeResult } from "./plugins/contract.ts";
import { coreConfigSchemas } from "./plugins/core/schemas.ts";
import { installedPluginField, registry as builtInRegistry } from "./plugins/registry.ts";
import type { RegisteredNode } from "./plugins/registry.ts";
import { createRedactor } from "./redact.ts";
import { createSandbox } from "./sandbox.ts";
import type { Sandbox } from "./sandbox.ts";
import { dayIn, isTimeZone } from "./schedule.ts";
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

function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function failed(message: string, nodeId: string | null, output: JsonValue = null): ExecuteResult {
  return { status: "error", output, error: { message, nodeId } };
}

function todayOf(triggerType: string, payload: JsonValue) {
  const record =
    triggerType === "schedule_trigger" && payload && typeof payload === "object" ? payload : {};
  const scheduledAt = "scheduledAt" in record ? record.scheduledAt : null;
  const timezone = "timezone" in record ? record.timezone : null;
  const time = typeof scheduledAt === "string" ? Date.parse(scheduledAt) : Number.NaN;
  return dayIn(
    Number.isNaN(time) ? new Date() : new Date(time),
    typeof timezone === "string" && isTimeZone(timezone) ? timezone : "UTC",
  );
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

  const scope: { nodes: Record<string, JsonValue> } = { nodes: {} };
  const redactor = createRedactor([
    ...Object.values(options.secrets),
    ...Object.values(installedPlugins).flatMap((installed) => Object.values(installed.values)),
  ]);
  let sandbox: Sandbox | null = null;
  let sandboxPromise = null as Promise<Sandbox> | null;
  let activeLoopValue: JsonValue = null;
  let lastOutput: JsonValue = null;
  let seq = 0;
  let recorded = 0;
  let emitQueue = Promise.resolve();

  async function sandboxOf() {
    if (sandbox) return sandbox;
    if (!sandboxPromise) {
      sandboxPromise = createSandbox({
        memoryBytes: limits.sandboxMemoryBytes,
        timeoutMs: limits.codeTimeoutMs,
        today,
      }).then((created) => {
        created.setGlobal("trigger", options.triggerPayload);
        created.setGlobal("secrets", options.secrets);
        created.setGlobal("nodes", scope.nodes);
        created.setGlobal("loop", null);
        activeLoopValue = null;
        sandbox = created;
        return created;
      });
    }
    return sandboxPromise;
  }

  function syncLoop(active: Sandbox, loopValue: JsonValue) {
    if (loopValue === activeLoopValue) return;
    active.setGlobal("loop", loopValue);
    activeLoopValue = loopValue;
  }

  async function evaluate(expression: string, loopValue: JsonValue) {
    const active = await sandboxOf();
    syncLoop(active, loopValue);
    try {
      return active.evaluate(expression);
    } catch (error) {
      throw new Error(`{{ ${expression} }} failed: ${messageOf(error)}`);
    }
  }

  async function runCode(code: string, loopValue: JsonValue) {
    const active = await sandboxOf();
    syncLoop(active, loopValue);
    return active.runCode(code);
  }

  function setNodeOutput(key: string, value: JsonValue) {
    scope.nodes[key] = value;
    sandbox?.setNodeOutput(key, value);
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

  function installedOf(node: GraphNode, definition: RegisteredNode): InstallValues | null {
    const expected = definition.install;
    if (!expected) return null;
    const id = node.config[installedPluginField];
    if (typeof id !== "string" || !id) {
      throw new Error(`Choose a ${expected.label} plugin for ${node.key}.`);
    }
    const found = installedPlugins[id];
    if (!found) {
      throw new Error(
        `${node.key} uses a ${expected.label} plugin that was deleted or is not available. Choose another one.`,
      );
    }
    if (found.plugin !== expected.plugin.id || found.type !== expected.name) {
      throw new Error(`${found.name} is not a ${expected.label} plugin. Choose another one.`);
    }
    return found.values;
  }

  async function configOf(
    node: GraphNode,
    definition: RegisteredNode,
    evalExpression: (expression: string) => Promise<JsonValue>,
  ) {
    if (definition.templates === "raw") {
      return { config: definition.config.parse(node.config), resolved: null };
    }
    const { [installedPluginField]: _installed, ...rest } = node.config;
    const resolved = await resolveDeep(rest, evalExpression);
    const parsed = definition.config.safeParse(resolved);
    if (!parsed.success) {
      throw new Error(`The settings are not valid. ${z.prettifyError(parsed.error)}`);
    }
    return { config: parsed.data, resolved };
  }

  async function runDefinition(
    node: GraphNode,
    definition: RegisteredNode,
    loopValue: JsonValue,
    setInput: (input: JsonValue) => void,
  ): Promise<NodeResult> {
    if (definition.isTrigger) {
      setInput(null);
      const continues = definition.trigger?.webhook?.continues?.(options.triggerPayload) ?? true;
      return { output: options.triggerPayload, ...(continues ? {} : { handles: [] }) };
    }
    if (!definition.run) throw new Error(`${definition.label} cannot run on its own.`);
    const evalExpression = (expression: string) => evaluate(expression, loopValue);
    const runScript = (code: string) => runCode(code, loopValue);
    const installed = installedOf(node, definition);
    const { config, resolved } = await configOf(node, definition, evalExpression);
    if (resolved !== null) setInput(resolved);
    return definition.run({
      ...createPluginContext({ plugin: definition.plugin, host, limits, signal }),
      node,
      config,
      installed,
      triggerPayload: options.triggerPayload,
      evaluate: evalExpression,
      runCode: runScript,
      host,
      setInput,
    });
  }

  async function runLoop(
    node: GraphNode,
    loopValue: JsonValue,
    setInput: (input: JsonValue) => void,
  ): Promise<NodeResult> {
    const config = coreConfigSchemas.loop.parse(node.config);
    const items = await resolveTemplate(config.items, (expression) =>
      evaluate(expression, loopValue),
    );
    setInput({ items });
    if (!Array.isArray(items)) {
      throw new Error("Items must be a list, for example {{ nodes.http_1.body.items }}.");
    }
    if (items.length > limits.maxLoopIterations) {
      throw new Error(
        `The list has ${items.length} items. A loop can run at most ${limits.maxLoopIterations} times.`,
      );
    }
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
      const definition = registry.nodeOf(node.type);
      if (!definition) {
        throw new Error(`${node.key} is a ${node.type} node, which is not available in this app.`);
      }
      const result =
        node.type === "loop" && definition.plugin.isCore
          ? await runLoop(node, loopValue, setInput)
          : await runDefinition(node, definition, loopValue, setInput);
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
    if (definition && node.type === "loop" && definition.plugin.isCore) {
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
    await sandboxPromise?.then(
      (created) => created.dispose(),
      () => undefined,
    );
  }
}
