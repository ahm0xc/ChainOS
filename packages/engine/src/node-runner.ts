import { z } from "zod";

import { resolveDeep, resolveJsonSource, resolveTemplate } from "./expressions.ts";
import type { GraphNode, JsonValue } from "./graph.ts";
import { evaluatePlain, parsePlain } from "./plain-expression.ts";
import type { Plain, PlainRoot } from "./plain-expression.ts";
import { createPluginContext } from "./plugins/context.ts";
import type {
  InstallValues,
  InstalledPlugin,
  NodeContext,
  NodeResult,
  NodeTool,
} from "./plugins/contract.ts";
import { truthy } from "./plugins/core/resolve.ts";
import { coreConfigSchemas } from "./plugins/core/schemas.ts";
import { installedPluginField } from "./plugins/registry.ts";
import type { RegisteredNode, Registry } from "./plugins/registry.ts";
import { createRedactor, secretValuesOf, sensitiveValuesOf } from "./redact.ts";
import { createSandbox } from "./sandbox.ts";
import type { Sandbox } from "./sandbox.ts";
import { dayIn, isTimeZone } from "./schedule.ts";
import type { EngineHost, EngineLimits, LoopPass, LoopPlan, RunInfo } from "./types.ts";

export type NodeRunnerOptions = {
  registry: Registry;
  triggerPayload: JsonValue;
  nodes: Record<string, JsonValue>;
  secrets: Record<string, string>;
  installedPlugins: Record<string, InstalledPlugin>;
  host: EngineHost;
  limits: EngineLimits;
  signal?: AbortSignal;
  today: string;
  run?: RunInfo | null;
  workflowId?: string;
  deadline?: number;
};

export type NodePause = Pick<NodeContext<unknown>, "resumed" | "suspend">;

export type ToolArgs = { [key: string]: JsonValue };

export type NodeExtras = {
  pause?: NodePause;
  tools?: NodeTool[];
  toolArgs?: ToolArgs | null;
  nodeSignal?: AbortSignal;
};

export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function todayOf(triggerType: string, payload: JsonValue) {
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

export function isCoreLoop(node: GraphNode, definition: RegisteredNode) {
  return node.type === "loop" && definition.plugin.isCore;
}

export function isLoopStop(node: GraphNode, definition: RegisteredNode) {
  return node.type === "stop_loop" && definition.plugin.isCore;
}

export function loopInputOf(plan: LoopPlan): JsonValue {
  if (plan.mode === "until") return { until: plan.until, maxPasses: plan.maxPasses };
  return plan.batchSize > 1
    ? { items: plan.items, batchSize: plan.batchSize }
    : { items: plan.items };
}

export function loopPassesOf(plan: LoopPlan): LoopPass[] | null {
  if (plan.mode === "until") return null;
  const passes: LoopPass[] = [];
  for (let start = 0; start < plan.items.length; start += plan.batchSize) {
    const items = plan.items.slice(start, start + plan.batchSize);
    passes.push({ item: items[0] ?? null, index: passes.length, items });
  }
  return passes;
}

export function createNodeRunner(options: NodeRunnerOptions) {
  const { host, limits, signal, installedPlugins } = options;
  const nodes = options.nodes;
  const redactor = createRedactor([
    ...Object.values(options.secrets),
    ...Object.values(installedPlugins).flatMap((installed) =>
      secretValuesOf(
        installed.values,
        options.registry.installOf(installed.plugin, installed.type)?.fields,
      ),
    ),
  ]);
  let sandbox: Sandbox | null = null;
  let sandboxPromise = null as Promise<Sandbox> | null;
  let activeLoopValue: JsonValue = null;
  let activeToolArgs: ToolArgs | null = null;

  async function sandboxOf() {
    if (sandbox) return sandbox;
    if (!sandboxPromise) {
      sandboxPromise = createSandbox({
        memoryBytes: limits.sandboxMemoryBytes,
        timeoutMs: limits.codeTimeoutMs,
        today: options.today,
      }).then((created) => {
        created.setGlobal("trigger", options.triggerPayload);
        created.setGlobal("secrets", options.secrets);
        created.setGlobal("nodes", nodes);
        created.setGlobal("loop", null);
        created.setGlobal("run", options.run ?? null);
        created.setGlobal("tool", null);
        activeLoopValue = null;
        activeToolArgs = null;
        sandbox = created;
        return created;
      });
    }
    return sandboxPromise;
  }

  function syncScope(active: Sandbox, loopValue: JsonValue, toolArgs: ToolArgs | null) {
    if (loopValue !== activeLoopValue) {
      active.setGlobal("loop", loopValue);
      activeLoopValue = loopValue;
    }
    if (toolArgs !== activeToolArgs) {
      active.setGlobal("tool", toolArgs);
      activeToolArgs = toolArgs;
    }
  }

  const plainExpressions = new Map<string, Plain | null>();

  function plainOf(expression: string) {
    let plain = plainExpressions.get(expression);
    if (plain === undefined) {
      plain = parsePlain(expression);
      plainExpressions.set(expression, plain);
    }
    return plain;
  }

  function evaluateHere(expression: string, loopValue: JsonValue) {
    if (sandboxPromise && !sandbox) return null;
    const plain = plainOf(expression);
    if (!plain) return null;
    const values: Record<PlainRoot, JsonValue> = {
      trigger: options.triggerPayload,
      nodes,
      secrets: options.secrets,
      loop: loopValue,
      run: options.run ?? null,
    };
    return evaluatePlain(plain, {
      valueOf: (root) => values[root],
      isUnchanged: (root, nodeKey) => !sandbox?.isTouched(root, nodeKey),
      hasPlainPrototypes: !sandbox?.hasRun(),
    });
  }

  async function evaluate(expression: string, loopValue: JsonValue, toolArgs: ToolArgs | null) {
    const plain = evaluateHere(expression, loopValue);
    if (plain) return plain.value;
    const active = await sandboxOf();
    syncScope(active, loopValue, toolArgs);
    return active.evaluate(expression);
  }

  async function runCode(code: string, loopValue: JsonValue, toolArgs: ToolArgs | null) {
    const active = await sandboxOf();
    syncScope(active, loopValue, toolArgs);
    return active.runCode(code);
  }

  function setNodeOutput(key: string, value: JsonValue) {
    nodes[key] = value;
    sandbox?.setNodeOutput(key, value);
  }

  function definitionOf(node: GraphNode) {
    const definition = options.registry.nodeOf(node.type);
    if (!definition) {
      throw new Error(`${node.key} is a ${node.type} node, which is not available in this app.`);
    }
    return definition;
  }

  function installedOf(node: GraphNode, definition: RegisteredNode): InstalledPlugin | null {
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
    return found;
  }

  async function saveInstalled(found: InstalledPlugin, values: InstallValues) {
    const replaced: InstallValues = {};
    for (const name of Object.keys(values)) {
      const current = found.values[name];
      if (current !== undefined) replaced[name] = current;
    }
    Object.assign(found.values, values);
    redactor.add(sensitiveValuesOf(Object.values(values)));
    await host.saveInstalledPlugin?.(found.id, values, replaced);
  }

  async function configOf(
    node: GraphNode,
    definition: RegisteredNode,
    evalExpression: (expression: string) => Promise<JsonValue>,
  ) {
    if (definition.templates === "raw") {
      return { config: definition.config.parse(definition.upgrade(node.config)), resolved: null };
    }
    const { [installedPluginField]: _installed, ...rest } = definition.upgrade(node.config);
    const jsonFields = new Set(
      definition.fields.flatMap((field) =>
        field.kind === "code" && field.language === "json" ? [field.name] : [],
      ),
    );
    const resolved: Record<string, JsonValue> = {};
    for (const [name, value] of Object.entries(rest)) {
      resolved[name] =
        typeof value === "string" && jsonFields.has(name)
          ? await resolveJsonSource(value, evalExpression)
          : await resolveDeep(value, evalExpression);
    }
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
    extras: NodeExtras = {},
  ): Promise<NodeResult> {
    const { pause, tools = [], toolArgs = null, nodeSignal } = extras;
    if (definition.isTrigger) {
      setInput(null);
      const continues = definition.trigger?.webhook?.continues?.(options.triggerPayload) ?? true;
      return { output: options.triggerPayload, ...(continues ? {} : { handles: [] }) };
    }
    if (!definition.run) throw new Error(`${definition.label} cannot run on its own.`);
    const evalExpression = (expression: string) => evaluate(expression, loopValue, toolArgs);
    const runScript = (code: string) => runCode(code, loopValue, toolArgs);
    const found = installedOf(node, definition);
    const { config, resolved } = await configOf(node, definition, evalExpression);
    if (resolved !== null) setInput(resolved);
    return definition.run({
      ...createPluginContext({
        plugin: definition.plugin,
        host,
        limits,
        signal: nodeSignal ?? signal,
      }),
      node,
      config,
      installed: found?.values ?? null,
      saveInstalled: async (values) => {
        if (found) await saveInstalled(found, values);
      },
      triggerPayload: options.triggerPayload,
      workflowId: options.workflowId,
      deadline: options.deadline,
      evaluate: evalExpression,
      runCode: runScript,
      host,
      setInput,
      resumed: pause?.resumed ?? null,
      suspend:
        pause?.suspend ??
        (() => {
          throw new Error(
            `${definition.label} would pause the run here, which a node test cannot do. Run the workflow to try it.`,
          );
        }),
      tools,
    });
  }

  async function loopCountOf(
    source: string,
    label: string,
    evalExpression: (expression: string) => Promise<JsonValue>,
  ) {
    const value = await resolveTemplate(source.trim() || "1", evalExpression);
    const count = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    if (typeof count !== "number" || !Number.isInteger(count) || count < 1) {
      throw new Error(`${label} must be a whole number of 1 or more.`);
    }
    return count;
  }

  async function loopPlanOf(
    node: GraphNode,
    loopValue: JsonValue,
    setInput: (input: JsonValue) => void,
  ): Promise<LoopPlan> {
    const config = coreConfigSchemas.loop.parse(node.config);
    const evalExpression = (expression: string) => evaluate(expression, loopValue, null);
    if (config.mode === "until") {
      const maxPasses = await loopCountOf(config.maxPasses, "Maximum passes", evalExpression);
      setInput({ until: config.until, maxPasses });
      if (maxPasses > limits.maxLoopIterations) {
        throw new Error(
          `Maximum passes is ${maxPasses}. A loop can run at most ${limits.maxLoopIterations} times.`,
        );
      }
      return { mode: "until", until: config.until, maxPasses };
    }
    const items = await resolveTemplate(config.items, evalExpression);
    setInput({ items });
    if (!Array.isArray(items)) {
      throw new Error("Items must be a list, for example {{ nodes.http_1.body.items }}.");
    }
    const batchSize = await loopCountOf(config.batchSize, "Batch size", evalExpression);
    const plan: LoopPlan = { mode: "items", items, batchSize };
    setInput(loopInputOf(plan));
    const passes = Math.ceil(items.length / batchSize);
    if (passes > limits.maxLoopIterations) {
      const size = batchSize > 1 ? `, which is ${passes} batches of ${batchSize}` : "";
      throw new Error(
        `The list has ${items.length} items${size}. A loop can run at most ${limits.maxLoopIterations} times.`,
      );
    }
    return plan;
  }

  async function loopIsDone(until: string, pass: LoopPass) {
    if (until.trim() === "") return false;
    return truthy(await resolveTemplate(until, (expression) => evaluate(expression, pass, null)));
  }

  async function dispose() {
    await sandboxPromise?.then(
      (created) => created.dispose(),
      () => undefined,
    );
  }

  return { redactor, setNodeOutput, definitionOf, runDefinition, loopPlanOf, loopIsDone, dispose };
}
