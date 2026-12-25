import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  shouldInterruptAfterDeadline,
} from "quickjs-emscripten-core";
import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten-core";

import type { JsonValue } from "./graph.ts";

export type SandboxScopeName = "trigger" | "nodes" | "secrets" | "loop" | "run" | "tool";

export type Sandbox = {
  setGlobal: (name: SandboxScopeName, value: JsonValue) => void;
  setNodeOutput: (key: string, value: JsonValue) => void;
  evaluate: (expression: string) => JsonValue;
  runCode: (code: string) => JsonValue;
  dispose: () => void;
};

type SandboxOptions = { memoryBytes: number; timeoutMs: number; today: string };

const pageBytes = 64 * 1024;
const minimumPages = 256;

// QuickJS's own memory limit does not count allocation sizes in this build
// (malloc_usable_size is unavailable under Emscripten), so a script could grow
// the heap to 2 GB. Each sandbox instead gets its own WebAssembly memory with a
// hard maximum, which the engine enforces and which is freed with the sandbox.
function loadModule(memoryBytes: number) {
  const memory = new WebAssembly.Memory({
    initial: minimumPages,
    maximum: Math.max(minimumPages, Math.floor(memoryBytes / pageBytes)),
  });
  return newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmMemory: memory }));
}

const bootstrap = `
globalThis.trigger = null
globalThis.nodes = {}
globalThis.secrets = {}
globalThis.loop = null
globalThis.tool = null
globalThis.fromAI = (name, description, type, fallback) => {
  const args = globalThis.tool
  if (args && Object.prototype.hasOwnProperty.call(args, name) && args[name] !== null) return args[name]
  if (fallback !== undefined) return fallback
  if (args) return null
  throw new Error('fromAI("' + name + '") only has a value when an AI Agent calls this node as a tool. Give it a default to test the node, such as fromAI("' + name + '", "", "string", "example").')
}
globalThis.console = { log() {}, info() {}, warn() {}, error() {}, debug() {} }
globalThis.__encode = (value) => {
  if (value === undefined) return 'null'
  const text = JSON.stringify(value)
  return text === undefined ? 'null' : text
}
;(() => {
  const dayOf = (year, month, day) => new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10)
  const partsOf = () => globalThis.__today.split('-').map(Number)
  const countOf = (value, name, unit) => {
    const count = Number(value)
    if (!Number.isInteger(count)) throw new Error(name + ' takes a whole number of ' + unit + ', such as ' + name + '(1).')
    return count
  }
  globalThis.today = () => globalThis.__today
  globalThis.daysAgo = (days = 0) => {
    const [year, month, day] = partsOf()
    return dayOf(year, month - 1, day - countOf(days, 'daysAgo', 'days'))
  }
  globalThis.monthStart = (monthsAgo = 0) => {
    const [year, month] = partsOf()
    return dayOf(year, month - 1 - countOf(monthsAgo, 'monthStart', 'months'), 1)
  }
  globalThis.monthEnd = (monthsAgo = 0) => {
    const [year, month] = partsOf()
    return dayOf(year, month - countOf(monthsAgo, 'monthEnd', 'months'), 0)
  }
})()
`;

function literal(value: JsonValue) {
  return `JSON.parse(${JSON.stringify(JSON.stringify(value ?? null))})`;
}

function messageOf(context: QuickJSContext, error: QuickJSHandle, timeoutMs: number) {
  const dumped: unknown = context.dump(error);
  error.dispose();
  const text =
    dumped && typeof dumped === "object" && "message" in dumped
      ? String((dumped as { message: unknown }).message)
      : dumped === null || dumped === undefined
        ? ""
        : typeof dumped === "string"
          ? dumped
          : JSON.stringify(dumped);
  if (text === "interrupted") {
    return `Code ran longer than ${Math.round(timeoutMs / 100) / 10} seconds and was stopped.`;
  }
  if (!text || text === "out of memory" || text === "null") {
    return "Code used more memory than a run is allowed.";
  }
  const name =
    dumped && typeof dumped === "object" && "name" in dumped
      ? String((dumped as { name: unknown }).name)
      : "";
  return name && name !== "Error" ? `${name}: ${text}` : text;
}

export async function createSandbox(options: SandboxOptions): Promise<Sandbox> {
  const module = await loadModule(options.memoryBytes);
  const runtime = module.newRuntime({ maxStackSizeBytes: 512 * 1024 });
  const context = runtime.newContext();

  function evalHandle(code: string) {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + options.timeoutMs));
    try {
      const result = context.evalCode(code);
      if (result.error) {
        throw new Error(messageOf(context, result.error, options.timeoutMs));
      }
      return result.value;
    } finally {
      runtime.removeInterruptHandler();
    }
  }

  function run(code: string) {
    evalHandle(code).dispose();
  }

  function decode(handle: QuickJSHandle): JsonValue {
    const text = context.getString(handle);
    handle.dispose();
    return JSON.parse(text) as JsonValue;
  }

  function settle(promise: QuickJSHandle): JsonValue {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + options.timeoutMs));
    try {
      for (;;) {
        const state = context.getPromiseState(promise);
        if (state.type === "fulfilled") return decode(state.value);
        if (state.type === "rejected") {
          throw new Error(messageOf(context, state.error, options.timeoutMs));
        }
        const jobs = runtime.executePendingJobs();
        if (jobs.error) {
          throw new Error(messageOf(context, jobs.error, options.timeoutMs));
        }
        if (jobs.value === 0 && !runtime.hasPendingJob()) {
          const last = context.getPromiseState(promise);
          if (last.type === "pending") {
            throw new Error("Code is waiting on a promise that never settles.");
          }
        }
      }
    } finally {
      runtime.removeInterruptHandler();
      promise.dispose();
    }
  }

  run(`globalThis.__today = ${JSON.stringify(options.today)}`);
  run(bootstrap);

  return {
    setGlobal(name, value) {
      run(`globalThis.${name} = ${literal(value)}`);
    },
    setNodeOutput(key, value) {
      run(`globalThis.nodes[${JSON.stringify(key)}] = ${literal(value)}`);
    },
    evaluate(expression) {
      return decode(evalHandle(`__encode((\n${expression}\n))`));
    },
    runCode(code) {
      return settle(
        evalHandle(
          `(async function () {\nreturn __encode(await (async function () {\n${code}\n})())\n})()`,
        ),
      );
    },
    dispose() {
      context.dispose();
      runtime.dispose();
    },
  };
}
