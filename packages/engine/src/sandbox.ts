import type { EventEmitter } from "node:events";
import { Worker } from "node:worker_threads";

import type { JsonValue } from "./graph.ts";
import type { SandboxReply, SandboxRequest } from "./sandbox-worker.ts";

export type SandboxScopeName = "trigger" | "nodes" | "secrets" | "loop" | "run" | "tool";

export type Sandbox = {
  setGlobal: (name: SandboxScopeName, value: JsonValue) => void;
  setNodeOutput: (key: string, value: JsonValue) => void;
  evaluate: (expression: string) => Promise<JsonValue>;
  runCode: (code: string) => Promise<JsonValue>;
  dispose: () => void;
};

type SandboxOptions = { memoryBytes: number; timeoutMs: number; today: string };
// bun-types resolves a Node typing whose Worker lacks the emitter methods.
type SandboxWorker = Worker & EventEmitter;

const startLimitMs = 30_000;
const killGraceMs = 1000;
const maxIdleWorkers = 4;
const idleLimitMs = 60_000;
const idleWorkers: { worker: SandboxWorker; timer: ReturnType<typeof setTimeout> }[] = [];

export function idleSandboxCount() {
  return idleWorkers.length;
}

function forgetIdle(worker: SandboxWorker) {
  const index = idleWorkers.findIndex((idle) => idle.worker === worker);
  if (index === -1) return;
  clearTimeout(idleWorkers[index]!.timer);
  idleWorkers.splice(index, 1);
}

function keepIdle(worker: SandboxWorker) {
  const timer = setTimeout(() => {
    forgetIdle(worker);
    void worker.terminate();
  }, idleLimitMs);
  timer.unref();
  idleWorkers.push({ worker, timer });
}

function takeIdle() {
  const idle = idleWorkers.pop();
  if (idle) clearTimeout(idle.timer);
  return idle?.worker;
}

function literal(value: JsonValue) {
  return `JSON.parse(${JSON.stringify(JSON.stringify(value ?? null))})`;
}

async function startWorker() {
  // Imported on demand so a bundler gives the worker its own chunk, which is the file the thread runs.
  const { workerRole, workerUrl } = await import("./sandbox-worker.ts");
  if (workerUrl === import.meta.url) {
    throw new Error("The code sandbox was bundled into the server and cannot start.");
  }
  const worker = new Worker(new URL(workerUrl), {
    workerData: { role: workerRole },
  }) as SandboxWorker;
  worker.unref();
  worker.on("error", (error) => console.error("A code sandbox crashed", error));
  worker.on("exit", () => forgetIdle(worker));
  return worker;
}

// The worker stops slow scripts itself. This limit covers a single built-in call that never
// checks the time, which only ending the thread can stop.
function exchange(
  worker: SandboxWorker,
  request: SandboxRequest,
  limit: { ms: number; message: string; signal?: AbortSignal },
) {
  return new Promise<SandboxReply>((resolve, reject) => {
    const detach = () => {
      clearTimeout(timer);
      worker.off("message", onReply);
      worker.off("error", onError);
      worker.off("exit", onExit);
      limit.signal?.removeEventListener("abort", onAbort);
    };
    const onReply = (reply: SandboxReply) => {
      detach();
      resolve(reply);
    };
    const onError = (error: unknown) => {
      detach();
      void worker.terminate();
      reject(error);
    };
    const onExit = () => onError(new Error("The code sandbox stopped unexpectedly."));
    const onAbort = () => onError(new Error("The code sandbox is closed."));
    const timer = setTimeout(() => onError(new Error(limit.message)), limit.ms);
    limit.signal?.addEventListener("abort", onAbort);
    worker.on("message", onReply);
    worker.on("error", onError);
    worker.on("exit", onExit);
    worker.postMessage(request);
  });
}

function release(worker: SandboxWorker) {
  if (idleWorkers.length >= maxIdleWorkers) {
    void worker.terminate();
    return;
  }
  exchange(
    worker,
    { type: "close" },
    { ms: startLimitMs, message: "The code sandbox did not close." },
  ).then(
    (reply) => {
      if (reply.ok && idleWorkers.length < maxIdleWorkers) keepIdle(worker);
      else void worker.terminate();
    },
    () => undefined,
  );
}

export async function createSandbox(options: SandboxOptions): Promise<Sandbox> {
  const timeoutMessage = `Code ran longer than ${Math.round(options.timeoutMs / 100) / 10} seconds and was stopped.`;
  const pending = new Map<string, string>();
  const applied = new Map<string, string>();
  let queue: Promise<unknown> = Promise.resolve();
  let isBusy = false;
  const closing = new AbortController();

  async function open() {
    const opened = takeIdle() ?? (await startWorker());
    const reply = await exchange(
      opened,
      {
        type: "open",
        memoryBytes: options.memoryBytes,
        timeoutMs: options.timeoutMs,
        timeoutMessage,
        today: options.today,
      },
      { ms: startLimitMs, message: "The code sandbox did not start." },
    );
    if (!reply.ok) {
      void opened.terminate();
      throw new Error(reply.message);
    }
    return opened;
  }

  let worker: SandboxWorker | null = await open();

  async function perform(type: "evaluate" | "code", code: string, changes: [string, string][]) {
    for (const [key, value] of changes) applied.set(key, value);
    let setup = changes;
    if (!worker && !closing.signal.aborted) {
      const opened = await open();
      if (closing.signal.aborted) release(opened);
      else {
        worker = opened;
        setup = [...applied];
      }
    }
    if (!worker || closing.signal.aborted) throw new Error("The code sandbox is closed.");
    const failure = (message: string) =>
      new Error(type === "evaluate" ? `{{ ${code} }} failed: ${message}` : message);
    // A script that awaits gets the time limit once before its first pause and once after it.
    const limitMs = options.timeoutMs * (type === "code" ? 2 : 1) + killGraceMs;
    let reply: SandboxReply;
    isBusy = true;
    try {
      reply = await exchange(
        worker,
        { type, setup, code },
        { ms: limitMs, message: timeoutMessage, signal: closing.signal },
      );
    } catch (error) {
      worker = null;
      throw failure(error instanceof Error ? error.message : String(error));
    } finally {
      isBusy = false;
    }
    if (reply.ok) return JSON.parse(reply.text) as JsonValue;
    if (!reply.isSetupFailure) throw failure(reply.message);
    // A value that does not fit can leave the interpreter broken, so the next call starts a new one.
    void worker.terminate();
    worker = null;
    throw new Error(reply.message);
  }

  function send(type: "evaluate" | "code", code: string) {
    const changes = [...pending];
    pending.clear();
    const result = queue.then(() => perform(type, code, changes));
    queue = result.catch(() => undefined);
    return result;
  }

  return {
    setGlobal(name, value) {
      pending.set(name, `globalThis.${name} = ${literal(value)}`);
    },
    setNodeOutput(key, value) {
      pending.set(`nodes.${key}`, `globalThis.nodes[${JSON.stringify(key)}] = ${literal(value)}`);
    },
    evaluate(expression) {
      return send("evaluate", expression);
    },
    runCode(code) {
      return send("code", code);
    },
    dispose() {
      if (closing.signal.aborted) return;
      closing.abort();
      if (!worker || isBusy) return;
      release(worker);
      worker = null;
    },
  };
}
