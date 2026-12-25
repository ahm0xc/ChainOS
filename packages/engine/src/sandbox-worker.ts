import { parentPort, workerData } from "node:worker_threads";
import type { MessagePort } from "node:worker_threads";

import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  shouldInterruptAfterDeadline,
} from "quickjs-emscripten-core";
import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten-core";

export type SandboxSetup = [key: string, code: string][];

type OpenRequest = {
  type: "open";
  memoryBytes: number;
  timeoutMs: number;
  timeoutMessage: string;
  today: string;
};

export type SandboxRequest =
  | OpenRequest
  | { type: "evaluate" | "code"; setup: SandboxSetup; code: string }
  | { type: "close" };

export type SandboxReply =
  | { ok: true; text: string }
  | { ok: false; message: string; isSetupFailure?: boolean };

export const workerUrl = import.meta.url;
export const workerRole = "chainos-sandbox";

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

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function openScope(options: OpenRequest) {
  const module = await loadModule(options.memoryBytes);
  const runtime = module.newRuntime({ maxStackSizeBytes: 512 * 1024 });
  const context: QuickJSContext = runtime.newContext();

  function messageOf(error: QuickJSHandle) {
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
    if (text === "interrupted") return options.timeoutMessage;
    if (!text || text === "out of memory" || text === "null") {
      return "Code used more memory than a run is allowed.";
    }
    const name =
      dumped && typeof dumped === "object" && "name" in dumped
        ? String((dumped as { name: unknown }).name)
        : "";
    return name && name !== "Error" ? `${name}: ${text}` : text;
  }

  function evalHandle(code: string) {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + options.timeoutMs));
    try {
      const result = context.evalCode(code);
      if (result.error) {
        throw new Error(messageOf(result.error));
      }
      return result.value;
    } finally {
      runtime.removeInterruptHandler();
    }
  }

  function run(code: string) {
    evalHandle(code).dispose();
  }

  function read(handle: QuickJSHandle) {
    const text = context.getString(handle);
    handle.dispose();
    return text;
  }

  function settle(promise: QuickJSHandle) {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + options.timeoutMs));
    try {
      for (;;) {
        const state = context.getPromiseState(promise);
        if (state.type === "fulfilled") return read(state.value);
        if (state.type === "rejected") {
          throw new Error(messageOf(state.error));
        }
        const jobs = runtime.executePendingJobs();
        if (jobs.error) {
          throw new Error(messageOf(jobs.error));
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
    apply(setup: SandboxSetup) {
      for (const [, code] of setup) run(code);
    },
    evaluate(expression: string) {
      return read(evalHandle(`__encode((\n${expression}\n))`));
    },
    runCode(code: string) {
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

function serve(port: MessagePort) {
  let scope: Awaited<ReturnType<typeof openScope>> | null = null;

  async function handle(request: SandboxRequest): Promise<SandboxReply> {
    if (request.type === "evaluate" || request.type === "code") {
      if (!scope) throw new Error("The code sandbox is closed.");
      try {
        scope.apply(request.setup);
      } catch (error) {
        return { ok: false, message: errorText(error), isSetupFailure: true };
      }
      const text =
        request.type === "code" ? scope.runCode(request.code) : scope.evaluate(request.code);
      return { ok: true, text };
    }
    const previous = scope;
    scope = null;
    previous?.dispose();
    if (request.type === "open") scope = await openScope(request);
    return { ok: true, text: "" };
  }

  port.on("message", (request: SandboxRequest) => {
    void handle(request)
      .catch((error: unknown): SandboxReply => ({ ok: false, message: errorText(error) }))
      .then((reply) => port.postMessage(reply));
  });
}

if (parentPort && workerData?.role === workerRole) serve(parentPort);
