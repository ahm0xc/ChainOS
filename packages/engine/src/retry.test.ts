import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import { z } from "zod";

import { executeWorkflow } from "./execute.ts";
import { canonicalGraphJson, graphNodeSchema } from "./graph.ts";
import type { GraphNode, JsonValue, NodeRetry, WorkflowGraph } from "./graph.ts";
import { sendHttpRequest } from "./http.ts";
import { definePlugin } from "./plugins/contract.ts";
import { corePlugin } from "./plugins/core/index.ts";
import { createRegistry, defaultRetryOnOf } from "./plugins/registry.ts";
import {
  attachedFailureOf,
  backoffWaitOf,
  classifiedError,
  createTryLog,
  failureOf,
  httpFailureOf,
  notRetriedReasonOf,
  refusedPausePayload,
  retryAfterOf,
  retryPolicyOf,
} from "./retry.ts";
import type { Failure } from "./retry.ts";
import { defaultLimits } from "./types.ts";
import type { EngineHost, ResumeInput, StepRecord } from "./types.ts";

type Behaviour = { fail: string; failure?: Failure } | { ok: JsonValue };

const scripts = new Map<string, Behaviour[]>();
const calls: { key: string; at: number }[] = [];

const flaky = definePlugin({
  id: "flaky",
  name: "Flaky",
  description: "Fails as a test tells it to.",
  icon: "Database",
  hosts: ["127.0.0.1"],
  actions: {
    step: {
      label: "Step",
      description: "Follows its script.",
      keyPrefix: "step",
      config: z.object({}),
      fields: [],
      run: async ({ node }) => {
        calls.push({ key: node.key, at: Date.now() });
        const next = scripts.get(node.key)?.shift() ?? { ok: "done" };
        if ("ok" in next) return { output: next.ok };
        throw next.failure ? classifiedError(next.fail, next.failure) : new Error(next.fail);
      },
    },
    fetch: {
      label: "Fetch",
      description: "Turns a failed response into an error of its own, as many plugins do.",
      keyPrefix: "fetch",
      config: z.object({ url: z.string() }),
      fields: [],
      run: async ({ node, config, http }) => {
        calls.push({ key: node.key, at: Date.now() });
        const response = await http.request({ url: config.url, failOnErrorStatus: false });
        if (response.status >= 400) throw new Error(`The service said no (${response.status}).`);
        return { output: response.body };
      },
    },
    sequence: {
      label: "Sequence",
      description: "Sends requests in turn, then reads the last answer if told to.",
      keyPrefix: "sequence",
      config: z.object({
        url: z.string(),
        requests: z.array(z.object({ method: z.enum(["GET", "POST"]), path: z.string() })),
        parse: z.boolean().default(false),
      }),
      fields: [],
      run: async ({ node, config, http }) => {
        calls.push({ key: node.key, at: Date.now() });
        let body: JsonValue = null;
        for (const request of config.requests) {
          const response = await http.request({
            method: request.method,
            url: `${config.url}${request.path}`,
            failOnErrorStatus: false,
          });
          if (response.status >= 400 && !config.parse) {
            throw new Error(`The service said no (${response.status}).`);
          }
          body = response.body;
        }
        return { output: config.parse ? (JSON.parse(String(body)) as JsonValue) : body };
      },
    },
    resumable: {
      label: "Resumable",
      description: "Pauses the first time it runs and fails when resumed with fail.",
      keyPrefix: "resumable",
      config: z.object({}),
      fields: [],
      suspends: true,
      run: async ({ node, resumed, suspend }) => {
        calls.push({ key: node.key, at: Date.now() });
        if (resumed) {
          const payload = resumed.payload as { fail?: boolean } | null;
          if (payload?.fail) throw new Error("The called workflow failed.");
          return { output: "resumed" };
        }
        if (calls.length === 1) suspend({ kind: "time", until: Date.now() + 3_600_000 });
        return { output: "ran again" };
      },
    },
  },
});

function testServer() {
  const hits: string[] = [];
  const server = Bun.serve({
    port: 0,
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      hits.push(`${request.method} ${path}`);
      if (path === "/busy") return new Response("slow down", { status: 429 });
      if (path === "/unavailable") return new Response("<html>down</html>", { status: 503 });
      return Response.json({ ok: true });
    },
  });
  return { server, hits, url: `http://127.0.0.1:${server.port}` };
}

const registry = createRegistry([corePlugin, flaky]);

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

function graphOf(target: Partial<GraphNode> & Pick<GraphNode, "type">): WorkflowGraph {
  return {
    nodes: [
      { id: "start", type: "manual_trigger", key: "start", position, config: {}, onError: "stop" },
      { id: "call", key: "call", position, config: {}, onError: "stop", ...target },
    ],
    edges: [{ id: "e", source: "start", sourceHandle: "out", target: "call" }],
  };
}

function step(retry: NodeRetry | undefined, extra: Partial<GraphNode> = {}) {
  return graphOf({ type: "flaky.step", ...(retry ? { retry } : {}), ...extra });
}

async function drive<T>(promise: Promise<T>) {
  let settled = false;
  void promise.then(
    () => (settled = true),
    () => (settled = true),
  );
  while (!settled) {
    for (let turn = 0; turn < 5 && !settled; turn++) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    if (!settled) jest.advanceTimersToNextTimer();
  }
  return promise;
}

// Requests to a test server are left to finish on their own, because moving the clock would time them out.
async function run(
  graph: WorkflowGraph,
  resume?: ResumeInput,
  steps: StepRecord[] = [],
  moveClock = true,
) {
  const running = executeWorkflow({
    graph,
    triggerNodeId: "start",
    triggerPayload: null,
    secrets: {},
    host,
    registry,
    resume,
    limits: { ...defaultLimits, allowPrivateNetwork: true },
    onStep: (record) => {
      steps.push(record);
    },
  });
  const result = await (moveClock ? drive(running) : running);
  return { result, steps, call: steps.find((record) => record.nodeId === "call") };
}

function gapsOf(key = "call") {
  const times = calls.filter((item) => item.key === key).map((item) => item.at);
  return times.slice(1).map((time, index) => time - times[index]!);
}

function failTimes(count: number, failure?: Failure): Behaviour[] {
  return Array.from({ length: count }, (_, index) => ({ fail: `try ${index + 1}`, failure }));
}

const serverError: Failure = { kind: "transient", reason: "a 500 response", retryAfterMs: null };
const rateLimit: Failure = { kind: "rejected", reason: "a rate limit", retryAfterMs: null };
const notFound: Failure = { kind: "permanent", reason: "a 404 response", retryAfterMs: null };

beforeEach(() => {
  scripts.clear();
  calls.length = 0;
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("wait between tries", () => {
  const base = { maxTries: 5, waitMs: 1000, on: "any" as const };

  test("fixed waits the same time before each try", () => {
    const policy = retryPolicyOf({ ...base, backoff: "fixed" })!;
    expect([1, 2, 3, 4].map((tries) => backoffWaitOf(policy, tries))).toEqual([
      1000, 1000, 1000, 1000,
    ]);
  });

  test("linear adds the wait once more each time", () => {
    const policy = retryPolicyOf({ ...base, backoff: "linear" })!;
    expect([1, 2, 3, 4].map((tries) => backoffWaitOf(policy, tries))).toEqual([
      1000, 2000, 3000, 4000,
    ]);
  });

  test("exponential doubles the wait and stops at the maximum wait", () => {
    const policy = retryPolicyOf({ ...base, backoff: "exponential", maxWaitMs: 5000 })!;
    expect([1, 2, 3, 4, 5].map((tries) => backoffWaitOf(policy, tries))).toEqual([
      1000, 2000, 4000, 5000, 5000,
    ]);
  });

  test("a fixed wait is not cut short by a longest wait left over from another backoff", () => {
    const policy = retryPolicyOf({
      ...base,
      backoff: "fixed",
      waitMs: 10 * 60_000,
      maxWaitMs: 60_000,
    })!;
    expect(backoffWaitOf(policy, 1)).toBe(600_000);
    expect(backoffWaitOf(policy, 3)).toBe(600_000);
  });

  test("jitter keeps each wait between half and all of it", () => {
    const policy = retryPolicyOf({ ...base, backoff: "exponential", jitter: true })!;
    expect(backoffWaitOf(policy, 3, () => 0)).toBe(2000);
    expect(backoffWaitOf(policy, 3, () => 0.999_999)).toBe(4000);
    for (let index = 0; index < 500; index++) {
      const wait = backoffWaitOf(policy, 3);
      expect(wait).toBeGreaterThanOrEqual(2000);
      expect(wait).toBeLessThanOrEqual(4000);
    }
  });

  test("jitter never goes past the maximum wait", () => {
    const policy = retryPolicyOf({
      ...base,
      backoff: "exponential",
      jitter: true,
      maxWaitMs: 3000,
    })!;
    for (let index = 0; index < 200; index++) {
      expect(backoffWaitOf(policy, 4)).toBeLessThanOrEqual(3000);
    }
  });

  test("a run waits as the backoff says before each try", async () => {
    scripts.set("call", failTimes(4, serverError));
    const { result, call } = await run(
      step({ maxTries: 5, waitMs: 1000, backoff: "exponential", maxWaitMs: 5000, on: "any" }),
    );
    expect(result.status).toBe("success");
    expect(gapsOf()).toEqual([1000, 2000, 4000, 5000]);
    expect(call?.attempts?.map((attempt) => attempt.waitMs)).toEqual([
      1000,
      2000,
      4000,
      5000,
      undefined,
    ]);
  });

  test("a run with linear backoff waits longer each time", async () => {
    scripts.set("call", failTimes(3, serverError));
    await run(step({ maxTries: 4, waitMs: 500, backoff: "linear", on: "transient" }));
    expect(gapsOf()).toEqual([500, 1000, 1500]);
  });
});

describe("old settings", () => {
  test("settings saved before backoff still parse and keep their hash", () => {
    const saved = {
      id: "call",
      type: "http_request",
      key: "call",
      position,
      config: {},
      onError: "stop",
      retry: { maxTries: 5, waitMs: 5000 },
    };
    const parsed = graphNodeSchema.parse(saved);
    expect(parsed.retry).toEqual({ maxTries: 5, waitMs: 5000 });
    expect(retryPolicyOf(parsed.retry)).toMatchObject({ backoff: "fixed", on: "legacy" });
    expect(canonicalGraphJson({ nodes: [parsed], edges: [] })).toContain(
      '"retry":{"maxTries":5,"waitMs":5000}',
    );
  });

  test("old settings retry every error after the same wait", async () => {
    scripts.set("call", failTimes(2, notFound));
    const { result, call } = await run(step({ maxTries: 3, waitMs: 2000 }));
    expect(result.status).toBe("success");
    expect(gapsOf()).toEqual([2000, 2000]);
    expect(call?.attempts).toHaveLength(3);
  });

  test("old settings do not wait for Retry-After", async () => {
    scripts.set("call", failTimes(1, { ...rateLimit, retryAfterMs: 30_000 }));
    await run(step({ maxTries: 2, waitMs: 100 }));
    expect(gapsOf()).toEqual([100]);
  });

  test("old settings still say how many tries were made", async () => {
    scripts.set("call", failTimes(5));
    const { result } = await run(step({ maxTries: 2, waitMs: 0 }));
    expect(result.error?.message).toBe("try 2 (failed after 2 tries)");
  });
});

describe("what is retried", () => {
  test("statuses are sorted into rate limits, temporary failures and request errors", () => {
    expect(httpFailureOf(429, {}).kind).toBe("rejected");
    expect(httpFailureOf(503, {}).kind).toBe("rejected");
    expect(httpFailureOf(408, {}).kind).toBe("rejected");
    expect(httpFailureOf(403, { "x-ratelimit-remaining": "0" }).kind).toBe("rejected");
    expect(httpFailureOf(500, {}).kind).toBe("transient");
    expect(httpFailureOf(502, {}).kind).toBe("transient");
    expect(httpFailureOf(504, {}).kind).toBe("transient");
    for (const status of [400, 401, 403, 404, 409, 422, 501]) {
      expect(httpFailureOf(status, {}).kind).toBe("permanent");
    }
  });

  test("the thrown error wins, then a code in its causes, then the last request", () => {
    const wrapped = new Error("Could not query", { cause: { code: "40P01" } });
    expect(failureOf(wrapped).kind).toBe("rejected");
    expect(failureOf(new Error("reset", { cause: { code: "ECONNRESET" } })).kind).toBe("transient");
    expect(failureOf(classifiedError("no", notFound), rateLimit)).toEqual(notFound);
    expect(failureOf(new Error("plain"), serverError)).toEqual(serverError);
    expect(failureOf(new Error("plain"))).toMatchObject({ kind: "permanent", reason: null });
  });

  test("each mode says why it does not retry", () => {
    const transient = retryPolicyOf({ maxTries: 3, waitMs: 0, on: "transient" })!;
    const rejected = retryPolicyOf({ maxTries: 3, waitMs: 0, on: "rejected" })!;
    const any = retryPolicyOf({ maxTries: 3, waitMs: 0, on: "any" })!;
    expect(notRetriedReasonOf(transient, serverError)).toBeNull();
    expect(notRetriedReasonOf(transient, notFound)).toContain("a 404 response will not change");
    expect(notRetriedReasonOf(rejected, rateLimit)).toBeNull();
    expect(notRetriedReasonOf(rejected, serverError)).toContain("may already have happened");
    expect(notRetriedReasonOf(any, notFound)).toBeNull();
  });

  test("a request error is not retried and the step says why", async () => {
    scripts.set("call", failTimes(3, notFound));
    const { result, call } = await run(step({ maxTries: 3, waitMs: 0, on: "transient" }));
    expect(result.status).toBe("error");
    expect(result.error?.message).toBe("try 1");
    expect(calls).toHaveLength(1);
    expect(call?.attempts).toEqual([
      expect.objectContaining({
        error: "try 1",
        notRetried: "Not retried, because a 404 response will not change on another try.",
      }),
    ]);
  });

  test("an error that is not known to be temporary is not retried", async () => {
    scripts.set("call", failTimes(3));
    const { call } = await run(step({ maxTries: 3, waitMs: 0, on: "transient" }));
    expect(calls).toHaveLength(1);
    expect(call?.attempts?.[0]?.notRetried).toContain("only network errors");
  });

  test("refused requests only retries a rate limit and not a server error", async () => {
    scripts.set("call", [
      { fail: "busy", failure: rateLimit },
      { fail: "broken", failure: serverError },
    ]);
    const { result, call } = await run(step({ maxTries: 5, waitMs: 0, on: "rejected" }));
    expect(result.status).toBe("error");
    expect(calls).toHaveLength(2);
    expect(result.error?.message).toBe("broken (failed after 2 tries)");
    expect(call?.attempts?.[1]?.notRetried).toContain("may already have happened");
  });

  test("a node that runs past its time limit is retried, and the limit is per try", async () => {
    const slow = definePlugin({
      id: "slow",
      name: "Slow",
      description: "Takes its time.",
      icon: "Database",
      hosts: [],
      actions: {
        once: {
          label: "Once",
          description: "Hangs on the first call.",
          keyPrefix: "once",
          config: z.object({}),
          fields: [],
          run: async ({ signal }) => {
            calls.push({ key: "slow", at: Date.now() });
            if (calls.length > 1) return { output: "fast" };
            await new Promise((_resolve, reject) =>
              signal?.addEventListener("abort", () => reject(signal.reason), { once: true }),
            );
            return { output: null };
          },
        },
      },
    });
    const result = await drive(
      executeWorkflow({
        graph: graphOf({
          type: "slow.once",
          timeoutMs: 2000,
          retry: { maxTries: 2, waitMs: 0, on: "transient" },
        }),
        triggerNodeId: "start",
        triggerPayload: null,
        secrets: {},
        host,
        registry: createRegistry([corePlugin, slow]),
        limits: defaultLimits,
        onStep: () => undefined,
      }),
    );
    expect(result.status).toBe("success");
    expect(result.output).toBe("fast");
    expect(gapsOf("slow")).toEqual([2000]);
  });

  test("the error ends the run only after the last try, as On error says", async () => {
    scripts.set("call", failTimes(5, serverError));
    const { result, call } = await run(
      step({ maxTries: 3, waitMs: 0, on: "transient" }, { onError: "continue" }),
    );
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ error: "try 3 (failed after 3 tries)" });
    expect(call?.status).toBe("error");
    expect(call?.attempts).toHaveLength(3);
  });

  test("a step that worked after retries keeps every try", async () => {
    scripts.set("call", failTimes(2, serverError));
    const { call } = await run(step({ maxTries: 3, waitMs: 10, on: "transient" }));
    expect(call?.status).toBe("success");
    expect(call?.attempts?.map((attempt) => attempt.error)).toEqual(["try 1", "try 2", null]);
  });

  test("a node that works the first time records no tries", async () => {
    const { call } = await run(step({ maxTries: 3, waitMs: 10, on: "transient" }));
    expect(call?.attempts).toBeUndefined();
  });
});

describe("tries that may already have acted", () => {
  const ok = { method: "POST", failure: null };
  const busy = { method: "POST", failure: rateLimit };

  test("a refusal after a request that went through is no longer safe to repeat", () => {
    const sent = createTryLog();
    sent.observe(ok);
    sent.observe(busy);
    expect(sent.failureOf(new Error("said no"))).toMatchObject({
      kind: "transient",
      reason: "an earlier request in the same try",
    });

    const read = createTryLog();
    read.observe({ method: "GET", failure: null });
    read.observe(busy);
    expect(read.failureOf(new Error("said no")).kind).toBe("rejected");

    const refusedTwice = createTryLog();
    refusedTwice.observe(busy);
    refusedTwice.observe(busy);
    expect(refusedTwice.failureOf(new Error("said no")).kind).toBe("rejected");
  });

  test("a tool the node called counts as an action", () => {
    const log = createTryLog();
    log.noteAction();
    log.observe(busy);
    expect(log.failureOf(new Error("said no")).kind).toBe("transient");
  });

  test("an error from the code or the data is not blamed on the request before it", () => {
    const log = createTryLog();
    log.observe({ method: "GET", failure: { ...rateLimit, kind: "rejected" } });
    expect(log.failureOf(new SyntaxError("Unexpected token <")).kind).toBe("permanent");
    expect(log.failureOf(new TypeError("x is undefined")).kind).toBe("permanent");
    expect(log.failureOf(new Error("said no")).kind).toBe("rejected");
  });

  test("refused requests only does not repeat a try whose first request went through", async () => {
    const { server, hits, url } = testServer();
    try {
      const { result, call } = await run(
        graphOf({
          type: "flaky.sequence",
          config: {
            url,
            requests: [
              { method: "POST", path: "/send" },
              { method: "POST", path: "/busy" },
            ],
          },
          retry: { maxTries: 3, waitMs: 0, on: "rejected" },
        }),
        undefined,
        [],
        false,
      );
      expect(result.status).toBe("error");
      expect(hits).toEqual(["POST /send", "POST /busy"]);
      expect(call?.attempts?.[0]?.notRetried).toBe(
        "Not retried, because after an earlier request in the same try the action may already have happened.",
      );
    } finally {
      server.stop(true);
    }
  });

  test("a try that only read before it was refused is still retried", async () => {
    const { server, hits, url } = testServer();
    try {
      await run(
        graphOf({
          type: "flaky.sequence",
          config: {
            url,
            requests: [
              { method: "GET", path: "/read" },
              { method: "POST", path: "/busy" },
            ],
          },
          retry: { maxTries: 2, waitMs: 0, on: "rejected" },
        }),
        undefined,
        [],
        false,
      );
      expect(hits).toEqual(["GET /read", "POST /busy", "GET /read", "POST /busy"]);
    } finally {
      server.stop(true);
    }
  });

  test("a parse error after a 503 the node returned is not retried", async () => {
    const { server, hits, url } = testServer();
    try {
      const { result, call } = await run(
        graphOf({
          type: "flaky.sequence",
          config: { url, requests: [{ method: "GET", path: "/unavailable" }], parse: true },
          retry: { maxTries: 3, waitMs: 0, on: "transient" },
        }),
        undefined,
        [],
        false,
      );
      expect(result.status).toBe("error");
      expect(hits).toHaveLength(1);
      expect(call?.attempts?.[0]?.notRetried).toContain("only network errors");
    } finally {
      server.stop(true);
    }
  });

  test("a settings error is not retried and says why", async () => {
    const { call } = await run(
      graphOf({
        type: "flaky.sequence",
        config: { url: "x", requests: "not a list" },
        retry: { maxTries: 3, waitMs: 0, on: "transient" },
      }),
    );
    expect(call?.attempts?.[0]?.notRetried).toBe(
      "Not retried, because a settings error will not change on another try.",
    );
  });
});

describe("Retry-After", () => {
  test("the wait is read from Retry-After and rate limit headers", () => {
    const now = Date.parse("2027-01-01T00:00:00Z");
    expect(retryAfterOf(429, { "retry-after": "120" }, now)).toBe(120_000);
    expect(retryAfterOf(503, { "retry-after": "Fri, 01 Jan 2027 00:01:30 GMT" }, now)).toBe(90_000);
    expect(retryAfterOf(429, { "retry-after-ms": "1500" }, now)).toBe(1500);
    expect(retryAfterOf(429, { "x-ratelimit-reset": String(now / 1000 + 30) }, now)).toBe(30_000);
    expect(retryAfterOf(429, { "x-ratelimit-reset": "12" }, now)).toBe(12_000);
    expect(retryAfterOf(429, { "ratelimit-reset": "7" }, now)).toBe(7000);
    expect(retryAfterOf(429, { "x-ratelimit-reset-after": "2.5" }, now)).toBe(2500);
    expect(
      retryAfterOf(
        403,
        { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(now / 1000 + 60) },
        now,
      ),
    ).toBe(60_000);
    expect(retryAfterOf(500, { "x-ratelimit-reset": "12" }, now)).toBeNull();
    expect(retryAfterOf(429, {}, now)).toBeNull();
  });

  test("a longer Retry-After replaces the backoff, and a shorter one does not", async () => {
    scripts.set("call", [
      ...failTimes(1, { ...rateLimit, retryAfterMs: 20_000 }),
      ...failTimes(1, { ...rateLimit, retryAfterMs: 10 }),
    ]);
    const { call } = await run(step({ maxTries: 3, waitMs: 1000, on: "transient" }));
    expect(gapsOf()).toEqual([20_000, 1000]);
    expect(call?.attempts?.[0]).toMatchObject({ waitMs: 20_000, retryAfter: true });
    expect(call?.attempts?.[1]?.retryAfter).toBeUndefined();
  });

  test("a failed HTTP request carries what went wrong and when to try again", async () => {
    jest.useRealTimers();
    const server = Bun.serve({
      port: 0,
      fetch: () => new Response("slow down", { status: 429, headers: { "retry-after": "9" } }),
    });
    try {
      const error = await sendHttpRequest({
        method: "GET",
        url: `http://127.0.0.1:${server.port}`,
        headers: {},
        body: null,
        timeoutMs: 5000,
        retries: 0,
        failOnErrorStatus: true,
        maxResponseBytes: 1024,
        allowPrivateNetwork: true,
      }).catch((caught: unknown) => caught);
      expect(attachedFailureOf(error)).toEqual({
        kind: "rejected",
        reason: "a rate limit",
        retryAfterMs: 9000,
      });
    } finally {
      server.stop(true);
    }
  });

  test("a refused connection is a failure that is safe to repeat", async () => {
    jest.useRealTimers();
    const server = Bun.serve({ port: 0, fetch: () => new Response("") });
    const url = `http://127.0.0.1:${server.port}`;
    server.stop(true);
    const error = await sendHttpRequest({
      method: "POST",
      url,
      headers: {},
      body: "{}",
      timeoutMs: 5000,
      retries: 0,
      failOnErrorStatus: true,
      maxResponseBytes: 1024,
      allowPrivateNetwork: true,
    }).catch((caught: unknown) => caught);
    expect(attachedFailureOf(error)?.kind).toBe("rejected");
  });
});

describe("long retry waits", () => {
  type Saved = Pick<ResumeInput, "journal" | "wait">;

  // The run is saved as the database would keep it, so nothing in memory carries over to the resume.
  function restart(result: Awaited<ReturnType<typeof run>>["result"]): Saved {
    if (result.status !== "waiting") throw new Error(`The run did not pause: ${result.status}`);
    return JSON.parse(JSON.stringify({ journal: result.journal, wait: result.wait })) as Saved;
  }

  test("a wait longer than a minute pauses the run and the next try runs after a restart", async () => {
    scripts.set("call", failTimes(2, serverError));
    const graph = step({
      maxTries: 4,
      waitMs: 5 * 60_000,
      backoff: "exponential",
      on: "transient",
    });
    const steps: StepRecord[] = [];
    const first = await run(graph, undefined, steps);
    expect(first.result.status).toBe("waiting");
    expect(calls).toHaveLength(1);
    const saved = restart(first.result);
    expect(saved.wait.request).toMatchObject({
      kind: "retry",
      maxTries: 4,
      attempts: [{ error: "try 1", waitMs: 300_000 }],
    });
    expect(saved.wait.request.until).toBe(Date.now() + 300_000);
    expect(first.call).toBeUndefined();

    jest.advanceTimersByTime(300_000);
    const second = await run(graph, { ...saved, payload: { resumedBy: "time" } }, steps);
    expect(second.result.status).toBe("waiting");
    const again = restart(second.result);
    expect(again.wait.request).toMatchObject({ kind: "retry", until: Date.now() + 600_000 });

    jest.advanceTimersByTime(600_000);
    const third = await run(graph, { ...again, payload: { resumedBy: "time" } }, steps);
    expect(third.result.status).toBe("success");
    expect(calls).toHaveLength(3);
    const call = steps.find((record) => record.nodeId === "call");
    expect(call?.attempts?.map((attempt) => [attempt.error, attempt.waitMs])).toEqual([
      ["try 1", 300_000],
      ["try 2", 600_000],
      [null, undefined],
    ]);
    expect(call!.finishedAt - call!.startedAt).toBe(900_000);
    expect(steps.filter((record) => record.nodeId === "start")).toHaveLength(1);
  });

  test("a plugin that hides a 429 still gets the server's Retry-After and pauses for it", async () => {
    let hits = 0;
    const server = Bun.serve({
      port: 0,
      fetch: () => {
        hits++;
        return hits === 1
          ? new Response("busy", { status: 429, headers: { "retry-after": "120" } })
          : Response.json({ hits });
      },
    });
    try {
      const graph = graphOf({
        type: "flaky.fetch",
        config: { url: `http://127.0.0.1:${server.port}` },
        retry: { maxTries: 3, waitMs: 1000, backoff: "exponential", on: "rejected" },
      });
      const first = await run(graph, undefined, [], false);
      const saved = restart(first.result);
      expect(saved.wait.request).toMatchObject({
        kind: "retry",
        attempts: [{ error: "The service said no (429).", waitMs: 120_000, retryAfter: true }],
      });
      jest.advanceTimersByTime(120_000);
      const second = await run(graph, { ...saved, payload: { resumedBy: "time" } }, [], false);
      expect(second.result).toMatchObject({ status: "success", output: { hits: 2 } });
    } finally {
      server.stop(true);
    }
  });

  test("a Retry-After longer than a day is not waited for", async () => {
    scripts.set("call", failTimes(1, { ...rateLimit, retryAfterMs: 2 * 24 * 60 * 60_000 }));
    const { result, call } = await run(step({ maxTries: 3, waitMs: 0, on: "transient" }));
    expect(result.status).toBe("error");
    expect(call?.attempts?.[0]?.notRetried).toContain("asked to wait 2 days");
  });
});

describe("resumed nodes and refused pauses", () => {
  test("a retry after a resume starts the node afresh instead of reading the resume again", async () => {
    const graph = graphOf({
      type: "flaky.resumable",
      retry: { maxTries: 2, waitMs: 0, on: "any" },
    });
    const first = await run(graph);
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    const { journal, wait } = first.result;
    const second = await run(graph, { journal, wait, payload: { fail: true } });
    expect(second.result).toMatchObject({ status: "success", output: "ran again" });
    expect(calls).toHaveLength(3);
    expect(second.call?.attempts?.map((attempt) => attempt.error)).toEqual([
      "The called workflow failed.",
      null,
    ]);
  });

  test("a retry that cannot pause fails the node, and On error still applies", async () => {
    scripts.set("call", failTimes(3, serverError));
    const graph = step(
      { maxTries: 3, waitMs: 5 * 60_000, backoff: "fixed", on: "transient" },
      { onError: "continue" },
    );
    const first = await run(graph);
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    const { journal, wait } = first.result;
    const reason = "This workflow already has 1000 waiting runs, which is the most allowed.";
    const second = await run(graph, { journal, wait, payload: refusedPausePayload(reason) });
    expect(second.result).toMatchObject({ status: "success", output: { error: "try 1" } });
    expect(calls).toHaveLength(1);
    expect(second.call?.status).toBe("error");
    expect(second.call?.attempts).toEqual([
      expect.objectContaining({
        error: "try 1",
        notRetried: `Not retried, because the run could not pause for the next try. ${reason}`,
      }),
    ]);
    expect(second.call?.attempts?.[0]?.waitMs).toBeUndefined();
  });
});

describe("requests are retried in one place", () => {
  test("the HTTP Request node sends each try once when the node retries", async () => {
    jest.useRealTimers();
    let hits = 0;
    const server = Bun.serve({
      port: 0,
      fetch: () => {
        hits++;
        return new Response("down", { status: 500 });
      },
    });
    try {
      const { result } = await run(
        graphOf({
          type: "http_request",
          config: { url: `http://127.0.0.1:${server.port}`, retries: "3" },
          retry: { maxTries: 2, waitMs: 0, on: "transient" },
        }),
        undefined,
        [],
        false,
      );
      expect(result.status).toBe("error");
      expect(hits).toBe(2);
    } finally {
      server.stop(true);
    }
  });
});

describe("the default retry mode", () => {
  test("nodes that may act start on refused requests only, the rest on temporary errors", () => {
    expect(defaultRetryOnOf("http_request", { method: "POST" })).toBe("rejected");
    expect(defaultRetryOnOf("http_request", { method: "DELETE" })).toBe("rejected");
    expect(defaultRetryOnOf("slack.send_webhook_message", {})).toBe("rejected");
    expect(defaultRetryOnOf("http_request", { method: "GET" })).toBe("transient");
    expect(defaultRetryOnOf("http_request", {})).toBe("transient");
    expect(defaultRetryOnOf("set", {})).toBe("transient");
    expect(defaultRetryOnOf("code", {})).toBe("transient");
    expect(defaultRetryOnOf("manual_trigger", {})).toBe("transient");
  });
});

describe("retries inside loops and before a merge", () => {
  // Loop and Set settings run expressions in the code sandbox, which does not start under a fake clock.
  beforeEach(() => {
    jest.useRealTimers();
  });

  const twoInputs = [
    { id: "a", name: "a" },
    { id: "b", name: "b" },
  ];

  function nodeOf(
    id: string,
    type: string,
    config: Record<string, JsonValue> = {},
    extra: Partial<GraphNode> = {},
  ): GraphNode {
    return { id, type, key: id, position, config, onError: "stop", ...extra };
  }

  function into(source: string, input: string) {
    return {
      id: `${source}:${input}`,
      source,
      sourceHandle: "out",
      target: "merge",
      targetHandle: input,
    };
  }

  test("a node in a batched loop is retried in its pass and keeps its tries", async () => {
    scripts.set("call", [
      { fail: "try 1", failure: serverError },
      { ok: "first" },
      { ok: "second" },
    ]);
    const graph: WorkflowGraph = {
      nodes: [
        nodeOf("start", "manual_trigger"),
        nodeOf("each", "loop", { items: "{{ [1, 2, 3, 4] }}", batchSize: "2" }),
        nodeOf(
          "call",
          "flaky.step",
          {},
          {
            retry: { maxTries: 3, waitMs: 20, backoff: "fixed", on: "transient" },
          },
        ),
      ],
      edges: [
        { id: "e1", source: "start", sourceHandle: "out", target: "each" },
        { id: "e2", source: "each", sourceHandle: "each", target: "call" },
      ],
    };
    const { result, steps } = await run(graph, undefined, [], false);
    expect(result.status).toBe("success");
    expect(steps.find((record) => record.nodeId === "each")?.output).toEqual(["first", "second"]);
    const tries = steps.filter((record) => record.nodeId === "call").map((r) => r.attempts);
    expect(tries[0]?.map((attempt) => [attempt.error, attempt.waitMs])).toEqual([
      ["try 1", 20],
      [null, undefined],
    ]);
    expect(tries[1]).toBeUndefined();
    expect(gapsOf()[0]).toBeGreaterThanOrEqual(20);
  });

  test("a long retry wait in an until loop pauses, and the merge it feeds gets the later try", async () => {
    scripts.set("call", [{ fail: "try 1", failure: serverError }, { ok: "x" }, { ok: "y" }]);
    const graph: WorkflowGraph = {
      nodes: [
        nodeOf("start", "manual_trigger"),
        nodeOf("poll", "loop", { mode: "until", until: "{{ loop.index >= 1 }}", maxPasses: "3" }),
        nodeOf("count", "set", { fields: [{ key: "n", value: "{{ loop.index + 1 }}" }] }),
        nodeOf(
          "call",
          "flaky.step",
          {},
          {
            retry: { maxTries: 3, waitMs: 5 * 60_000, backoff: "fixed", on: "transient" },
          },
        ),
        nodeOf("merge", "merge", { inputs: twoInputs, mode: "object" }),
        nodeOf("end", "set", { fields: [{ key: "passes", value: "{{ nodes.poll.length }}" }] }),
      ],
      edges: [
        { id: "e1", source: "start", sourceHandle: "out", target: "poll" },
        { id: "e2", source: "poll", sourceHandle: "each", target: "count" },
        { id: "e3", source: "poll", sourceHandle: "each", target: "call" },
        into("count", "a"),
        into("call", "b"),
        { id: "e4", source: "poll", sourceHandle: "done", target: "end" },
      ],
    };
    const steps: StepRecord[] = [];
    const first = await run(graph, undefined, steps, false);
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    expect(first.result.wait.request).toMatchObject({
      kind: "retry",
      attempts: [{ error: "try 1", waitMs: 300_000 }],
    });
    expect(steps.filter((record) => record.nodeId === "merge")).toHaveLength(0);
    const saved = JSON.parse(
      JSON.stringify({ journal: first.result.journal, wait: first.result.wait }),
    ) as Pick<ResumeInput, "journal" | "wait">;

    const second = await run(graph, { ...saved, payload: { resumedBy: "time" } }, steps, false);
    expect(second.result.status).toBe("success");
    expect(second.result.output).toEqual({ passes: 2 });
    expect(steps.filter((record) => record.nodeId === "merge").map((r) => r.output)).toEqual([
      { a: { n: 1 }, b: "x" },
      { a: { n: 2 }, b: "y" },
    ]);
    expect(steps.filter((record) => record.nodeId === "count")).toHaveLength(2);
    const tries = steps.filter((record) => record.nodeId === "call").map((r) => r.attempts);
    expect(tries[0]?.map((attempt) => [attempt.error, attempt.waitMs])).toEqual([
      ["try 1", 300_000],
      [null, undefined],
    ]);
    expect(tries[1]).toBeUndefined();
    expect(calls.filter((item) => item.key === "call")).toHaveLength(3);
  });

  test("a node that fails every try and continues reaches the merge as failed", async () => {
    scripts.set("call", failTimes(3, serverError));
    const graph: WorkflowGraph = {
      nodes: [
        nodeOf("start", "manual_trigger"),
        nodeOf(
          "call",
          "flaky.step",
          {},
          {
            onError: "continue",
            retry: { maxTries: 3, waitMs: 20, backoff: "fixed", on: "transient" },
          },
        ),
        nodeOf("right", "set", { fields: [{ key: "ok", value: "{{ true }}" }] }),
        nodeOf("merge", "merge", { inputs: twoInputs, mode: "object" }),
      ],
      edges: [
        { id: "e1", source: "start", sourceHandle: "out", target: "call" },
        { id: "e2", source: "start", sourceHandle: "out", target: "right" },
        into("call", "a"),
        into("right", "b"),
      ],
    };
    const { result, steps, call } = await run(graph, undefined, [], false);
    expect(result.status).toBe("success");
    expect(call?.attempts).toHaveLength(3);
    expect(call?.error).toBe("try 3 (failed after 3 tries)");
    const merged = steps.find((record) => record.nodeId === "merge");
    expect(merged?.input).toMatchObject({ inputs: { a: { status: "failed", from: "call" } } });
    expect(merged?.output).toEqual({ a: null, b: { ok: true } });
  });
});
