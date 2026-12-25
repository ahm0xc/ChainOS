import { parentPort, workerData } from "node:worker_threads";
import type { MessagePort } from "node:worker_threads";

import variant from "@jitl/quickjs-singlefile-mjs-release-sync";
import {
  newQuickJSWASMModuleFromVariant,
  newVariant,
  shouldInterruptAfterDeadline,
} from "quickjs-emscripten-core";
import type { QuickJSContext, QuickJSHandle } from "quickjs-emscripten-core";

// The JSON of each value, by its name in the scope. A node's output is named nodes.<key>.
export type SandboxSetup = [name: string, json: string][];

type OpenRequest = {
  type: "open";
  memoryBytes: number;
  timeoutMs: number;
  timeoutMessage: string;
  today: string;
};

type ScriptRequest = { type: "evaluate" | "code"; setup: SandboxSetup; code: string };

export type SandboxRequest = OpenRequest | ScriptRequest | { type: "close" };

export type SandboxReply =
  | { ok: true; text: string; touched?: string[] }
  | { ok: false; message: string; touched?: string[]; isBroken?: boolean };

export const workerUrl = import.meta.url;
export const workerRole = "chainos-sandbox";

type ImportObject = Parameters<typeof WebAssembly.instantiate>[1];

const pageBytes = 64 * 1024;
const minimumPages = 256;
let compiled: WebAssembly.Module | null = null;

// QuickJS's own memory limit does not count allocation sizes in this build
// (malloc_usable_size is unavailable under Emscripten), so a script could grow
// the heap to 2 GB. Each sandbox instead gets its own WebAssembly memory with a
// hard maximum, which the engine enforces and which is freed with the sandbox.
async function loadModule(memoryBytes: number) {
  const wasmMemory = new WebAssembly.Memory({
    initial: minimumPages,
    maximum: Math.max(minimumPages, Math.floor(memoryBytes / pageBytes)),
  });
  if (compiled) {
    const wasmModule = compiled;
    return newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmMemory, wasmModule }));
  }
  // The interpreter is embedded as text and would be decoded and compiled again for every sandbox.
  // The first load keeps the compiled module for the ones after it.
  const { instantiate } = WebAssembly;
  const keepCompiled = async (source: Uint8Array<ArrayBuffer>, imports?: ImportObject) => {
    compiled = await WebAssembly.compile(source);
    return { module: compiled, instance: await instantiate(compiled, imports) };
  };
  WebAssembly.instantiate = keepCompiled as typeof instantiate;
  try {
    return await newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmMemory }));
  } finally {
    WebAssembly.instantiate = instantiate;
  }
}

const bootstrap = `
globalThis.__provide = ((load, touch) => {
  const parse = JSON.parse
  const define = Object.defineProperty
  const keep = (target, key, value) =>
    define(target, key, { value, writable: true, enumerable: true, configurable: true })
  const provide = (target, key, name) =>
    define(target, key, {
      enumerable: true,
      configurable: true,
      get() {
        const value = parse(load(name))
        keep(target, key, value)
        return value
      },
      set(value) {
        touch(name)
        keep(target, key, value)
      },
    })
  return (name) => {
    if (name.startsWith('nodes.')) return provide(globalThis.nodes, name.slice(6), name)
    if (name !== 'nodes') return provide(globalThis, name, name)
    let nodes = {}
    define(globalThis, 'nodes', {
      enumerable: true,
      configurable: true,
      get: () => nodes,
      set(value) {
        touch('nodes')
        nodes = value
      },
    })
  }
})(globalThis.__load, globalThis.__touch)
delete globalThis.__load
delete globalThis.__touch
globalThis.trigger = null
globalThis.__provide('nodes')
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

const outOfMemory = "Code used more memory than a run is allowed.";

async function createScope(memoryBytes: number) {
  const module = await loadModule(memoryBytes);
  const runtime = module.newRuntime({ maxStackSizeBytes: 512 * 1024 });
  const context: QuickJSContext = runtime.newContext();
  const values = new Map<string, string>();
  const limits = { timeoutMs: 10_000, timeoutMessage: "" };
  let touched: string[] = [];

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
    if (text === "interrupted") return limits.timeoutMessage;
    if (!text || text === "out of memory" || text === "null") {
      return outOfMemory;
    }
    const name =
      dumped && typeof dumped === "object" && "name" in dumped
        ? String((dumped as { name: unknown }).name)
        : "";
    return name && name !== "Error" ? `${name}: ${text}` : text;
  }

  function evalHandle(code: string) {
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + limits.timeoutMs));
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
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + limits.timeoutMs));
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

  function expose(name: string, call: (value: string) => QuickJSHandle) {
    const handle = context.newFunction(name, (value) => call(context.getString(value)));
    context.setProp(context.global, name, handle);
    handle.dispose();
  }

  expose("__load", (name) => {
    touched.push(name);
    return context.newString(values.get(name) ?? "null");
  });
  expose("__touch", (name) => {
    touched.push(name);
    return context.undefined;
  });
  run(bootstrap);

  return {
    memoryBytes,
    begin(options: OpenRequest) {
      limits.timeoutMs = options.timeoutMs;
      limits.timeoutMessage = options.timeoutMessage;
      run(`globalThis.__today = ${JSON.stringify(options.today)}`);
    },
    apply(setup: SandboxSetup) {
      for (const [name, json] of setup) {
        values.set(name, json);
        run(`globalThis.__provide(${JSON.stringify(name)})`);
      }
    },
    takeTouched() {
      const names = touched;
      touched = [];
      return names;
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

type Scope = Awaited<ReturnType<typeof createScope>>;

function serve(port: MessagePort) {
  let scope: Scope | null = null;
  let spare: Promise<Scope | null> | null = null;

  async function openScope(options: OpenRequest) {
    const ready = await spare;
    spare = null;
    if (ready && ready.memoryBytes !== options.memoryBytes) ready.dispose();
    const opened =
      ready?.memoryBytes === options.memoryBytes ? ready : await createScope(options.memoryBytes);
    opened.begin(options);
    return opened;
  }

  function perform(active: Scope, request: ScriptRequest): SandboxReply {
    try {
      active.apply(request.setup);
      const text =
        request.type === "code" ? active.runCode(request.code) : active.evaluate(request.code);
      return { ok: true, text, touched: active.takeTouched() };
    } catch (error) {
      const message = errorText(error);
      const touched = active.takeTouched();
      // Loading a value that does not fit can leave the interpreter broken.
      const isBroken =
        error instanceof WebAssembly.RuntimeError ||
        (message === outOfMemory && touched.length > 0);
      return { ok: false, message: isBroken ? outOfMemory : message, touched, isBroken };
    }
  }

  async function handle(request: SandboxRequest): Promise<SandboxReply> {
    if (request.type === "evaluate" || request.type === "code") {
      if (!scope) throw new Error("The code sandbox is closed.");
      return perform(scope, request);
    }
    const previous = scope;
    scope = null;
    previous?.dispose();
    if (request.type === "open") scope = await openScope(request);
    return { ok: true, text: "" };
  }

  port.on("message", (request: SandboxRequest) => {
    const memoryBytes = scope?.memoryBytes;
    void handle(request)
      .catch((error: unknown): SandboxReply => ({ ok: false, message: errorText(error) }))
      .then((reply) => {
        port.postMessage(reply);
        // The next run finds a sandbox that is already open.
        if (request.type === "close" && reply.ok && memoryBytes !== undefined) {
          spare ??= createScope(memoryBytes).catch(() => null);
        }
      });
  });
}

if (parentPort && workerData?.role === workerRole) serve(parentPort);
