import { describe, expect, test } from "bun:test";

import { executeWorkflow } from "./execute.ts";
import type { GraphEdge, GraphNode, JsonValue, NodeType, WorkflowGraph } from "./graph.ts";
import { assertPublicUrl, isPrivateAddress } from "./network-guard.ts";
import { defaultLimits } from "./types.ts";
import type {
  EngineHost,
  EngineLimits,
  ResumeInput,
  RunInfo,
  StepRecord,
  WebhookResponse,
} from "./types.ts";

let column = 0;

function node(
  id: string,
  type: NodeType,
  config: Record<string, JsonValue> = {},
  onError: GraphNode["onError"] = "stop",
): GraphNode {
  return { id, type, key: id, position: { x: column++ * 100, y: 0 }, config, onError };
}

function edge(source: string, target: string, sourceHandle = "out"): GraphEdge {
  return { id: `${source}:${sourceHandle}:${target}`, source, sourceHandle, target };
}

function createHost() {
  const store = new Map<string, JsonValue>();
  const responses: WebhookResponse[] = [];
  const calls: { workflowId: string; input: JsonValue }[] = [];
  const host: EngineHost = {
    storage: {
      get: async (key) => store.get(key) ?? null,
      set: async (key, value) => {
        store.set(key, value);
      },
      delete: async (key) => {
        store.delete(key);
      },
      increment: async (key, by) => {
        const next = Number(store.get(key) ?? 0) + by;
        store.set(key, next);
        return next;
      },
    },
    runWorkflow: async (workflowId, input) => {
      calls.push({ workflowId, input });
      if (workflowId === "paused") return { waitingRunId: "child_run" };
      return { output: { from: workflowId, input } };
    },
    respond: (response) => {
      responses.push(response);
    },
  };
  return { host, store, responses, calls };
}

async function run(
  graph: WorkflowGraph,
  extra: {
    payload?: JsonValue;
    secrets?: Record<string, string>;
    limits?: Partial<EngineLimits>;
    signal?: AbortSignal;
    triggerNodeId?: string;
    resume?: ResumeInput;
    run?: RunInfo;
    steps?: StepRecord[];
    mock?: ReturnType<typeof createHost>;
  } = {},
) {
  const steps: StepRecord[] = extra.steps ?? [];
  const started: string[] = [];
  const ended: string[] = [];
  let active = 0;
  let maxConcurrent = 0;
  const mock = extra.mock ?? createHost();
  const result = await executeWorkflow({
    graph,
    triggerNodeId: extra.triggerNodeId ?? "start",
    triggerPayload: extra.payload ?? {},
    secrets: extra.secrets ?? {},
    resume: extra.resume,
    run: extra.run,
    host: mock.host,
    limits: { ...defaultLimits, ...extra.limits },
    signal: extra.signal,
    onNodeStart: (id) => {
      started.push(id);
      active++;
      if (active > maxConcurrent) maxConcurrent = active;
    },
    onNodeEnd: (id) => {
      ended.push(id);
      active--;
    },
    onStep: (step) => {
      steps.push(step);
    },
  });
  const byNode = (id: string) => steps.filter((step) => step.nodeId === id);
  return { ...mock, result, steps, started, ended, maxConcurrent, byNode };
}

describe("expressions and data flow", () => {
  test("trigger payload flows through set and expressions keep their types", async () => {
    const { result, byNode } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("shape", "set", {
            fields: [
              { key: "email", value: "{{ trigger.user.email }}" },
              { key: "count", value: "{{ trigger.items.length }}" },
              {
                key: "greeting",
                value: "Hi {{ trigger.user.name }}, you have {{ trigger.items.length }}",
              },
              { key: "nested", value: "{{ ({ a: { b: [1, 2] } }) }}" },
              { key: "plain", value: "no braces" },
            ],
          }),
        ],
        edges: [edge("start", "shape")],
      },
      { payload: { user: { email: "ada@example.com", name: "Ada" }, items: [1, 2, 3] } },
    );
    expect(result.status).toBe("success");
    expect(result.output).toEqual({
      email: "ada@example.com",
      count: 3,
      greeting: "Hi Ada, you have 3",
      nested: { a: { b: [1, 2] } },
      plain: "no braces",
    });
    expect(byNode("start")[0]?.output).toEqual({
      user: { email: "ada@example.com", name: "Ada" },
      items: [1, 2, 3],
    });
  });

  test("set in JSON mode accepts quoted and unquoted expressions", async () => {
    const quoted = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("shape", "set", { mode: "json", json: '{ "n": "{{ 1 + 1 }}", "s": "x{{ 2 }}" }' }),
      ],
      edges: [edge("start", "shape")],
    });
    expect(quoted.result.output).toEqual({ n: 2, s: "x2" });
    const unquoted = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("shape", "set", { mode: "json", json: '{ "n": {{ 1 + 1 }}, "s": {{ "a\\"b" }} }' }),
      ],
      edges: [edge("start", "shape")],
    });
    expect(unquoted.result.output).toEqual({ n: 2, s: 'a"b' });
  });

  test("a failing expression names the expression", async () => {
    const { result } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("shape", "set", { fields: [{ key: "a", value: "{{ missing.value }}" }] }),
      ],
      edges: [edge("start", "shape")],
    });
    expect(result.status).toBe("error");
    expect(result.error?.nodeId).toBe("shape");
    expect(result.error?.message).toContain("missing.value");
  });
});

describe("branching", () => {
  const graph = (condition: string): WorkflowGraph => ({
    nodes: [
      node("start", "manual_trigger"),
      node("check", "if", { condition }),
      node("yes", "set", { fields: [{ key: "branch", value: "yes" }] }),
      node("no", "set", { fields: [{ key: "branch", value: "no" }] }),
      node("join", "set", {
        fields: [{ key: "picked", value: "{{ (nodes.yes ?? nodes.no).branch }}" }],
      }),
    ],
    edges: [
      edge("start", "check"),
      edge("check", "yes", "true"),
      edge("check", "no", "false"),
      edge("yes", "join"),
      edge("no", "join"),
    ],
  });

  test("if runs only the true branch and the join runs once", async () => {
    const { result, steps } = await run(graph("{{ trigger.amount > 10 }}"), {
      payload: { amount: 20 },
    });
    expect(result.output).toEqual({ picked: "yes" });
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "check", "yes", "join"]);
  });

  test("if runs only the false branch", async () => {
    const { result, steps } = await run(graph("{{ trigger.amount > 10 }}"), {
      payload: { amount: 1 },
    });
    expect(result.output).toEqual({ picked: "no" });
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "check", "no", "join"]);
  });

  test("a node whose only inputs are dead is skipped along with its descendants", async () => {
    const { steps } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("check", "if", { condition: "false" }),
        node("a", "set"),
        node("b", "set"),
      ],
      edges: [edge("start", "check"), edge("check", "a", "true"), edge("a", "b")],
    });
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "check"]);
  });

  test("switch routes to the matching case or default", async () => {
    const build = (): WorkflowGraph => ({
      nodes: [
        node("start", "manual_trigger"),
        node("route", "switch", {
          value: "{{ trigger.type }}",
          cases: [
            { id: "c1", value: "order" },
            { id: "c2", value: '{{ "ref" + "und" }}' },
          ],
        }),
        node("order", "set", { fields: [{ key: "hit", value: "order" }] }),
        node("refund", "set", { fields: [{ key: "hit", value: "refund" }] }),
        node("other", "set", { fields: [{ key: "hit", value: "other" }] }),
      ],
      edges: [
        edge("start", "route"),
        edge("route", "order", "c1"),
        edge("route", "refund", "c2"),
        edge("route", "other", "default"),
      ],
    });
    expect((await run(build(), { payload: { type: "refund" } })).result.output).toEqual({
      hit: "refund",
    });
    expect((await run(build(), { payload: { type: "order" } })).result.output).toEqual({
      hit: "order",
    });
    expect((await run(build(), { payload: { type: "nope" } })).result.output).toEqual({
      hit: "other",
    });
  });

  test("only nodes reachable from the fired trigger run", async () => {
    const { steps } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("hook", "webhook_trigger"),
          node("a", "set"),
          node("b", "set"),
        ],
        edges: [edge("start", "a"), edge("hook", "b")],
      },
      { triggerNodeId: "hook" },
    );
    expect(steps.map((step) => step.nodeId)).toEqual(["hook", "b"]);
  });
});

describe("loops", () => {
  test("runs the body per item and emits results on done", async () => {
    const { result, byNode } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("each", "loop", { items: "{{ trigger.items }}" }),
          node("double", "set", {
            fields: [
              { key: "value", value: "{{ loop.item * 2 }}" },
              { key: "index", value: "{{ loop.index }}" },
            ],
          }),
          node("after", "set", {
            fields: [
              { key: "total", value: "{{ nodes.each.reduce((sum, row) => sum + row.value, 0) }}" },
              { key: "loop", value: "{{ loop }}" },
            ],
          }),
        ],
        edges: [
          edge("start", "each"),
          edge("each", "double", "each"),
          edge("each", "after", "done"),
        ],
      },
      { payload: { items: [1, 2, 3] } },
    );
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ total: 12, loop: null });
    expect(byNode("double")).toHaveLength(3);
    expect(byNode("each")[0]?.output).toEqual([
      { value: 2, index: 0 },
      { value: 4, index: 1 },
      { value: 6, index: 2 },
    ]);
    expect(byNode("after")).toHaveLength(1);
  });

  test("nested loops restore the outer loop item", async () => {
    const { result, byNode } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("outer", "loop", { items: "{{ trigger.rows }}" }),
          node("inner", "loop", { items: "{{ loop.item }}" }),
          node("cell", "set", { fields: [{ key: "v", value: "{{ loop.item + 1 }}" }] }),
          node("row", "set", {
            fields: [
              { key: "sum", value: "{{ nodes.inner.reduce((s, c) => s + c.v, 0) }}" },
              { key: "size", value: "{{ loop.item.length }}" },
            ],
          }),
        ],
        edges: [
          edge("start", "outer"),
          edge("outer", "inner", "each"),
          edge("inner", "cell", "each"),
          edge("inner", "row", "done"),
        ],
      },
      { payload: { rows: [[1, 2], [3]] } },
    );
    expect(result.output).toEqual([
      { sum: 5, size: 2 },
      { sum: 4, size: 1 },
    ]);
    expect(byNode("cell")).toHaveLength(3);
  });

  test("rejects a list longer than the limit and a value that is not a list", async () => {
    const graph = (items: string): WorkflowGraph => ({
      nodes: [node("start", "manual_trigger"), node("each", "loop", { items })],
      edges: [edge("start", "each")],
    });
    const tooMany = await run(graph("{{ [1, 2, 3] }}"), { limits: { maxLoopIterations: 2 } });
    expect(tooMany.result.error?.message).toContain("at most 2");
    const notList = await run(graph("{{ 5 }}"));
    expect(notList.result.error?.message).toContain("must be a list");
  });
});

describe("relative dates", () => {
  const dates = (type: NodeType, payload: JsonValue) =>
    run(
      {
        nodes: [
          node("start", type),
          node("out", "set", {
            mode: "json",
            json: '{ "today": "{{ today() }}", "yesterday": "{{ daysAgo(1) }}", "weekAgo": "{{ daysAgo(7) }}", "from": "{{ monthStart(1) }}", "to": "{{ monthEnd(1) }}" }',
          }),
        ],
        edges: [edge("start", "out")],
      },
      { payload },
    );

  test("a schedule run counts from the scheduled day in its time zone", async () => {
    const { result } = await dates("schedule_trigger", {
      scheduledAt: "2026-03-01T19:00:00.000Z",
      firedAt: "2026-03-05T00:00:00.000Z",
      cron: "0 1 * * *",
      timezone: "Asia/Dhaka",
    });
    expect(result.output).toEqual({
      today: "2026-03-02",
      yesterday: "2026-03-01",
      weekAgo: "2026-02-23",
      from: "2026-02-01",
      to: "2026-02-28",
    });
  });

  test("other triggers count from the current UTC day", async () => {
    const { result } = await dates("manual_trigger", {
      scheduledAt: "2020-01-01T00:00:00.000Z",
      timezone: "Asia/Dhaka",
    });
    const now = new Date().toISOString().slice(0, 10);
    const before = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const output = result.output as { today: string; yesterday: string };
    expect([now, before]).toContain(output.today);
    expect(output.yesterday < output.today).toBe(true);
  });

  test("a count that is not a whole number fails the node", async () => {
    const { result } = await run({
      nodes: [node("start", "manual_trigger"), node("js", "code", { code: "return daysAgo('x')" })],
      edges: [edge("start", "js")],
    });
    expect(result.error?.message).toContain("daysAgo takes a whole number of days");
  });
});

describe("code node and sandbox limits", () => {
  const graph = (code: string): WorkflowGraph => ({
    nodes: [node("start", "manual_trigger"), node("js", "code", { code })],
    edges: [edge("start", "js")],
  });

  test("returns a value and can be async", async () => {
    const sync = await run(graph("return { doubled: trigger.n * 2, keys: Object.keys(nodes) }"), {
      payload: { n: 21 },
    });
    expect(sync.result.output).toEqual({ doubled: 42, keys: ["start"] });
    const asynchronous = await run(
      graph("const value = await Promise.resolve(7); console.log(value); return value + 1"),
    );
    expect(asynchronous.result.output).toBe(8);
    expect((await run(graph("const unused = 1"))).result.output).toBeNull();
  });

  test("has no access to the host", async () => {
    const { result } = await run(
      graph(
        "return [typeof process, typeof require, typeof fetch, typeof Bun, typeof globalThis.setTimeout]",
      ),
    );
    expect(result.output).toEqual([
      "undefined",
      "undefined",
      "undefined",
      "undefined",
      "undefined",
    ]);
  });

  test("thrown errors fail the node with the message", async () => {
    const { result } = await run(graph('throw new Error("bad input")'));
    expect(result.status).toBe("error");
    expect(result.error).toEqual({ message: "bad input", nodeId: "js" });
  });

  test("an infinite loop is stopped by the time limit", async () => {
    const { result } = await run(graph("for (;;) {}"), { limits: { codeTimeoutMs: 200 } });
    expect(result.status).toBe("error");
    expect(result.error?.message).toContain("ran longer");
  });

  test("runaway allocation is stopped by the memory limit quickly", async () => {
    const started = Date.now();
    const { result } = await run(
      graph('const rows = []; for (;;) rows.push("x".repeat(1024 * 64) + rows.length)'),
      {
        limits: { sandboxMemoryBytes: 4 * 1024 * 1024, codeTimeoutMs: 5000 },
      },
    );
    expect(result.status).toBe("error");
    expect(result.error?.nodeId).toBe("js");
    expect(result.error?.message).toContain("more memory");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test("a promise that never settles is reported", async () => {
    const { result } = await run(graph("await new Promise(() => {})"));
    expect(result.error?.message).toContain("never settles");
  });
});

describe("errors, secrets and cancellation", () => {
  test("onError continue records the error and follows the out edge", async () => {
    const { result, byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("js", "code", { code: 'throw new Error("boom")' }, "continue"),
        node("after", "set", { fields: [{ key: "seen", value: "{{ nodes.js.error }}" }] }),
      ],
      edges: [edge("start", "js"), edge("js", "after")],
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ seen: "boom" });
    expect(byNode("js")[0]).toMatchObject({
      status: "error",
      error: "boom",
      output: { error: "boom" },
    });
  });

  test("secret values are redacted from recorded steps but usable downstream", async () => {
    const { result, steps } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("shape", "set", {
            fields: [
              { key: "auth", value: "Bearer {{ secrets.API_KEY }}" },
              { key: "length", value: "{{ secrets.API_KEY.length }}" },
            ],
          }),
          node(
            "js",
            "code",
            { code: 'throw new Error("denied for " + secrets.API_KEY)' },
            "continue",
          ),
        ],
        edges: [edge("start", "shape"), edge("shape", "js")],
      },
      { secrets: { API_KEY: 'sk-live-"quoted"-123' } },
    );
    const recorded = JSON.stringify(steps);
    expect(recorded).not.toContain("sk-live");
    expect(recorded).toContain("Bearer [secret]");
    expect(steps.find((step) => step.nodeId === "js")?.error).toBe("denied for [secret]");
    expect(result.status).toBe("success");
  });

  test("a cycle is rejected before anything runs", async () => {
    const { result, steps } = await run({
      nodes: [node("start", "manual_trigger"), node("a", "set"), node("b", "set")],
      edges: [edge("start", "a"), edge("a", "b"), edge("b", "a")],
    });
    expect(result.status).toBe("error");
    expect(result.error?.message).toContain("cycle");
    expect(steps).toHaveLength(0);
  });

  test("aborting during a wait cancels the run", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const startedAt = Date.now();
    const { result, steps } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("pause", "wait", { seconds: "30" }),
          node("after", "set"),
        ],
        edges: [edge("start", "pause"), edge("pause", "after")],
      },
      { signal: controller.signal },
    );
    expect(result.status).toBe("canceled");
    expect(Date.now() - startedAt).toBeLessThan(2000);
    expect(steps.map((step) => step.nodeId)).toEqual(["start"]);
  });

  test("wait refuses to pause longer than the limit", async () => {
    const { result } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("pause", "wait", { amount: "3", unit: "days" }),
        ],
        edges: [edge("start", "pause")],
      },
      { limits: { maxWaitMs: 2 * 24 * 60 * 60_000 } },
    );
    expect(result.error?.message).toContain("at most 2 days");
  });

  test("steps past the recording limit are dropped but still run", async () => {
    const { result, steps } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("each", "loop", { items: "{{ [1, 2, 3, 4, 5] }}" }),
          node("body", "set", { fields: [{ key: "v", value: "{{ loop.item }}" }] }),
        ],
        edges: [edge("start", "each"), edge("each", "body", "each")],
      },
      { limits: { maxRecordedSteps: 3 } },
    );
    expect(result.output).toHaveLength(5);
    expect(steps).toHaveLength(3);
  });
});

describe("host nodes", () => {
  test("storage, run workflow and respond call the host", async () => {
    const { result, store, calls, responses } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("save", "storage", {
            operation: "set",
            key: "last_{{ trigger.id }}",
            value: "{{ trigger }}",
          }),
          node("count", "storage", { operation: "increment", key: "hits", value: "" }),
          node("count2", "storage", { operation: "increment", key: "hits", value: "4" }),
          node("read", "storage", { operation: "get", key: "last_7" }),
          node("child", "run_workflow", { workflowId: "wf-2", input: "{{ nodes.read }}" }),
          node("reply", "respond_webhook", {
            status: "201",
            headers: [{ key: "X-Hits", value: "{{ nodes.count2 }}" }],
            body: "{{ nodes.child }}",
          }),
        ],
        edges: [
          edge("start", "save"),
          edge("save", "count"),
          edge("count", "count2"),
          edge("count2", "read"),
          edge("read", "child"),
          edge("child", "reply"),
        ],
      },
      { payload: { id: 7 } },
    );
    expect(result.status).toBe("success");
    expect(store.get("last_7")).toEqual({ id: 7 });
    expect(store.get("hits")).toBe(5);
    expect(calls).toEqual([{ workflowId: "wf-2", input: { id: 7 } }]);
    expect(responses).toEqual([
      { status: 201, headers: { "X-Hits": "5" }, body: { from: "wf-2", input: { id: 7 } } },
    ]);
  });
});

describe("http request", () => {
  test("sends the request and parses a JSON response", async () => {
    const server = Bun.serve({
      port: 0,
      fetch: async (request) => {
        const url = new URL(request.url);
        if (url.pathname === "/redirect")
          return Response.redirect(`${url.origin}/echo?via=redirect`, 302);
        if (url.pathname === "/fail") return new Response("nope", { status: 503 });
        return Response.json({
          method: request.method,
          query: Object.fromEntries(url.searchParams),
          auth: request.headers.get("authorization"),
          contentType: request.headers.get("content-type"),
          body: await request.text(),
        });
      },
    });
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const graph = (
        config: Record<string, JsonValue>,
        onError: "stop" | "continue" = "stop",
      ): WorkflowGraph => ({
        nodes: [node("start", "manual_trigger"), node("call", "http_request", config, onError)],
        edges: [edge("start", "call")],
      });
      const allow = {
        limits: { allowPrivateNetwork: true },
        secrets: { TOKEN: "tok_12345" },
        payload: { id: 9 },
      };

      const posted = await run(
        graph({
          method: "POST",
          url: `${base}/echo`,
          headers: [{ key: "Authorization", value: "Bearer {{ secrets.TOKEN }}" }],
          query: [{ key: "page", value: "{{ trigger.id }}" }],
          bodyType: "json",
          body: '{ "id": {{ trigger.id }} }',
        }),
        allow,
      );
      expect(posted.result.output).toMatchObject({
        status: 200,
        body: {
          method: "POST",
          query: { page: "9" },
          auth: "Bearer tok_12345",
          contentType: "application/json",
          body: '{ "id": 9 }',
        },
      });
      expect(posted.byNode("call")[0]?.output).toMatchObject({ body: { auth: "Bearer [secret]" } });
      expect(JSON.stringify(posted.steps)).not.toContain("tok_12345");

      const redirected = await run(graph({ url: `${base}/redirect` }), allow);
      expect((redirected.result.output as { body: { query: JsonValue } }).body.query).toEqual({
        via: "redirect",
      });

      const failing = await run(graph({ url: `${base}/fail` }), allow);
      expect(failing.result.error?.message).toContain("status 503");

      const tolerated = await run(graph({ url: `${base}/fail`, failOnErrorStatus: "no" }), allow);
      expect(tolerated.result.output).toMatchObject({ status: 503, body: "nope" });

      const blocked = await run(graph({ url: `${base}/echo` }));
      expect(blocked.result.status).toBe("error");
      expect(blocked.result.error?.message).toContain("private or local address");
    } finally {
      await server.stop(true);
    }
  });
});

describe("network guard", () => {
  test("classifies private and public addresses", () => {
    for (const address of [
      "127.0.0.1",
      "10.1.2.3",
      "172.16.0.1",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "::1",
      "::",
      "fe80::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "64:ff9b::a00:1",
    ]) {
      expect(isPrivateAddress(address)).toBe(true);
    }
    for (const address of [
      "8.8.8.8",
      "1.1.1.1",
      "172.32.0.1",
      "2606:4700:4700::1111",
      "::ffff:8.8.8.8",
    ]) {
      expect(isPrivateAddress(address)).toBe(false);
    }
  });

  test("blocks local hosts, odd schemes and allows them when configured", async () => {
    await expect(assertPublicUrl(new URL("http://localhost:3000"), false)).rejects.toThrow(
      "private or local",
    );
    await expect(assertPublicUrl(new URL("http://[::1]/"), false)).rejects.toThrow(
      "private or local",
    );
    await expect(assertPublicUrl(new URL("http://169.254.169.254/latest"), false)).rejects.toThrow(
      "private or local",
    );
    await expect(assertPublicUrl(new URL("file:///etc/passwd"), true)).rejects.toThrow("Only http");
    await expect(assertPublicUrl(new URL("http://localhost:3000"), true)).resolves.toBeUndefined();
    await expect(assertPublicUrl(new URL("http://8.8.8.8/"), false)).resolves.toBeUndefined();
  });
});

describe("waiting and resuming", () => {
  type Extra = NonNullable<Parameters<typeof run>[1]>;

  async function pauseAndResume(graph: WorkflowGraph, payload: JsonValue, extra: Extra = {}) {
    const first = await run(graph, extra);
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    const { journal, wait } = first.result;
    const saved = JSON.parse(JSON.stringify({ journal, wait })) as Pick<
      ResumeInput,
      "journal" | "wait"
    >;
    const second = await run(graph, {
      ...extra,
      steps: first.steps,
      mock: first,
      resume: { ...saved, payload },
    });
    return { first, second, wait };
  }

  test("a short wait sleeps in place and a legacy seconds config still works", async () => {
    const { result } = await run({
      nodes: [node("start", "manual_trigger"), node("pause", "wait", { seconds: "0" })],
      edges: [edge("start", "pause")],
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ resumedBy: "time", waitedSeconds: 0 });
  });

  test("a long wait pauses the run and resumes without running earlier nodes again", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("count", "storage", { operation: "increment", key: "hits" }),
        node("pause", "wait", { amount: "2", unit: "hours" }),
        node("after", "set", {
          fields: [
            { key: "hits", value: "{{ nodes.count }}" },
            { key: "by", value: "{{ nodes.pause.resumedBy }}" },
          ],
        }),
      ],
      edges: [edge("start", "count"), edge("count", "pause"), edge("pause", "after")],
    };
    const { first, second, wait } = await pauseAndResume(graph, { resumedBy: "time" });
    expect(wait.nodeId).toBe("pause");
    expect(wait.request.kind).toBe("time");
    expect(wait.request.until).toBeGreaterThan(Date.now() + 7_000_000);
    expect(second.result.status).toBe("success");
    expect(second.result.output).toEqual({ hits: 1, by: "time" });
    expect(first.store.get("hits")).toBe(1);
    expect(second.steps.map((step) => step.nodeId)).toEqual(["start", "count", "pause", "after"]);
    expect(second.steps.map((step) => step.seq)).toEqual([0, 1, 2, 3]);
  });

  test("a wait inside a loop resumes at the same item", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("each", "loop", { items: "{{ [1, 2, 3] }}" }),
        node("count", "storage", { operation: "increment", key: "seen" }),
        node("gate", "if", { condition: "{{ loop.item === 2 }}" }),
        node("pause", "wait", { resume: "webhook" }),
        node("end", "set", { fields: [{ key: "last", value: "{{ nodes.count }}" }] }),
      ],
      edges: [
        edge("start", "each"),
        edge("each", "count", "each"),
        edge("count", "gate"),
        edge("gate", "pause", "true"),
        edge("each", "end", "done"),
      ],
    };
    const { first, second, wait } = await pauseAndResume(graph, {
      resumedBy: "webhook",
      data: { method: "POST", body: { ok: true } },
    });
    expect(wait.request.kind).toBe("webhook");
    expect(first.store.get("seen")).toBe(3);
    expect(second.result.status).toBe("success");
    expect(second.result.output).toEqual({ last: 3 });
    expect(second.byNode("count")).toHaveLength(3);
    expect(second.byNode("each")).toHaveLength(1);
    expect(second.byNode("pause")[0]?.output).toMatchObject({
      resumedBy: "webhook",
      method: "POST",
      body: { ok: true },
    });
  });

  test("a run can pause twice and keeps continued errors", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("bad", "code", { code: "throw new Error('nope')" }, "continue"),
        node("one", "wait", { amount: "1", unit: "days" }),
        node("two", "wait", { resume: "form", title: "Approve {{ nodes.bad.error }}" }),
        node("after", "set", {
          fields: [
            { key: "error", value: "{{ nodes.bad.error }}" },
            { key: "answer", value: "{{ nodes.two.answer }}" },
          ],
        }),
      ],
      edges: [edge("start", "bad"), edge("bad", "one"), edge("one", "two"), edge("two", "after")],
    };
    const { second: middle } = await pauseAndResume(graph, { resumedBy: "manual" });
    if (middle.result.status !== "waiting") throw new Error("The run did not pause again.");
    expect(middle.result.wait.nodeId).toBe("two");
    const { request } = middle.result.wait;
    expect(request.kind === "form" && request.form.title).toContain("Approve");
    const last = await run(graph, {
      steps: middle.steps,
      mock: middle,
      resume: {
        journal: middle.result.journal,
        wait: middle.result.wait,
        payload: { resumedBy: "form", data: { answer: "yes" } },
      },
    });
    expect(last.result.status).toBe("success");
    expect(last.result.output).toMatchObject({ answer: "yes" });
    expect(last.byNode("bad")).toHaveLength(1);
    expect(last.steps.map((step) => step.nodeId)).toEqual(["start", "bad", "one", "two", "after"]);
  });

  test("a called workflow that pauses suspends the caller until it finishes", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("call", "run_workflow", { workflowId: "paused" }),
        node("after", "set", { fields: [{ key: "got", value: "{{ nodes.call.value }}" }] }),
      ],
      edges: [edge("start", "call"), edge("call", "after")],
    };
    const { first, second, wait } = await pauseAndResume(graph, { output: { value: 7 } });
    expect(wait.request).toEqual({ kind: "workflow", until: null, runId: "child_run" });
    expect(first.calls).toHaveLength(1);
    expect(second.result.output).toEqual({ got: 7 });

    const failed = await pauseAndResume(graph, { output: null, error: "Child failed: boom" });
    expect(failed.second.result.status).toBe("error");
    expect(failed.second.result.error?.message).toBe("Child failed: boom");
  });

  test("a wait in one branch lets the other branches finish, and nothing runs twice", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("pause", "wait", { amount: "2", unit: "hours" }),
        node("slow", "wait", { seconds: "0.02" }),
        node("count", "storage", { operation: "increment", key: "hits" }),
        node("join", "set", {
          fields: [
            { key: "hits", value: "{{ nodes.count }}" },
            { key: "by", value: "{{ nodes.pause.resumedBy }}" },
          ],
        }),
      ],
      edges: [
        edge("start", "pause"),
        edge("start", "slow"),
        edge("slow", "count"),
        edge("pause", "join"),
        edge("count", "join"),
      ],
    };
    const { first, second } = await pauseAndResume(graph, { resumedBy: "time" });
    expect(first.started).toEqual(["start", "pause", "slow", "count"]);
    expect(second.result.status).toBe("success");
    expect(second.result.output).toEqual({ hits: 1, by: "time" });
    expect(second.started).toEqual(["pause", "join"]);
    expect(second.store.get("hits")).toBe(1);
    expect(new Set(second.steps.map((step) => step.seq)).size).toBe(5);
  });

  test("two branches that pause are waited for one after the other", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("call", "run_workflow", { workflowId: "paused" }),
        node("pause", "wait", { amount: "3", unit: "hours" }),
        node("join", "set", {
          fields: [
            { key: "got", value: "{{ nodes.call.value }}" },
            { key: "by", value: "{{ nodes.pause.resumedBy }}" },
          ],
        }),
      ],
      edges: [
        edge("start", "call"),
        edge("start", "pause"),
        edge("call", "join"),
        edge("pause", "join"),
      ],
    };
    const { first, second: middle } = await pauseAndResume(graph, { output: { value: 7 } });
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    expect(first.result.wait.nodeId).toBe("call");
    const parked = first.result.journal.parked.pause;
    expect(parked?.request.kind).toBe("time");
    if (middle.result.status !== "waiting") throw new Error("The run did not pause again.");
    expect(middle.result.wait).toEqual(parked!);
    expect(middle.result.journal.parked).toEqual({});
    const last = await run(graph, {
      steps: middle.steps,
      mock: middle,
      resume: {
        journal: middle.result.journal,
        wait: middle.result.wait,
        payload: { resumedBy: "time" },
      },
    });
    expect(last.result.output).toEqual({ got: 7, by: "time" });
    expect(last.calls).toHaveLength(1);
    expect(last.steps.map((step) => step.nodeId)).toEqual(["start", "call", "pause", "join"]);
  });

  test("a failure in another branch fails the run instead of pausing it", async () => {
    const { result } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("pause", "wait", { amount: "2", unit: "hours" }),
        node("bad", "code", { code: "throw new Error('nope')" }),
      ],
      edges: [edge("start", "pause"), edge("start", "bad")],
    });
    expect(result.status).toBe("error");
    expect(result.error?.nodeId).toBe("bad");
  });

  test("expressions can read the run links", async () => {
    const { result } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("link", "set", { fields: [{ key: "url", value: "{{ run.resumeUrl }}" }] }),
        ],
        edges: [edge("start", "link")],
      },
      { run: { id: "r1", resumeUrl: "https://x.test/api/resume/t", resumeFormUrl: "" } },
    );
    expect(result.output).toEqual({ url: "https://x.test/api/resume/t" });
  });
});

describe("parallel branches", () => {
  test("runs fanned-out HTTP checks concurrently and waits at join node", async () => {
    let inFlight = 0;
    let peak = 0;
    let releaseAll: (() => void) | undefined;
    const allArrived = new Promise<void>((resolve) => {
      releaseAll = resolve;
    });
    const server = Bun.serve({
      port: 0,
      fetch: async (request) => {
        const site = new URL(request.url).pathname.slice(1);
        inFlight++;
        if (inFlight > peak) peak = inFlight;
        if (inFlight === 3) releaseAll?.();
        await allArrived;
        inFlight--;
        return Response.json({ site, ok: true });
      },
    });
    try {
      const base = `http://127.0.0.1:${server.port}`;
      const { result, maxConcurrent, steps } = await run(
        {
          nodes: [
            node("start", "manual_trigger"),
            node("site1", "http_request", { url: `${base}/one` }),
            node("site2", "http_request", { url: `${base}/two` }),
            node("site3", "http_request", { url: `${base}/three` }),
            node("summary", "set", {
              fields: [
                { key: "one", value: "{{ nodes.site1.body.site }}" },
                { key: "two", value: "{{ nodes.site2.body.site }}" },
                { key: "three", value: "{{ nodes.site3.body.site }}" },
              ],
            }),
          ],
          edges: [
            edge("start", "site1"),
            edge("start", "site2"),
            edge("start", "site3"),
            edge("site1", "summary"),
            edge("site2", "summary"),
            edge("site3", "summary"),
          ],
        },
        { limits: { allowPrivateNetwork: true } },
      );
      expect(result.status).toBe("success");
      expect(result.output).toEqual({ one: "one", two: "two", three: "three" });
      expect(peak).toBe(3);
      expect(maxConcurrent).toBe(3);
      expect(steps.at(-1)?.nodeId).toBe("summary");
      expect(steps.map((step) => step.seq).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4]);
    } finally {
      await server.stop(true);
    }
  });

  test("respects maxConcurrentNodes without deadlocking loops", async () => {
    const { result, maxConcurrent, steps } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("w1", "wait", { seconds: "0.03" }),
          node("w2", "wait", { seconds: "0.03" }),
          node("w3", "wait", { seconds: "0.03" }),
          node("each", "loop", { items: "{{ [1, 2] }}" }),
          node("body", "wait", { seconds: "0.01" }),
        ],
        edges: [
          edge("start", "w1"),
          edge("start", "w2"),
          edge("start", "w3"),
          edge("w1", "each"),
          edge("w2", "each"),
          edge("w3", "each"),
          edge("each", "body", "each"),
        ],
      },
      { limits: { maxConcurrentNodes: 2 } },
    );
    expect(result.status).toBe("success");
    expect(maxConcurrent).toBeLessThanOrEqual(2);
    expect(steps.filter((s) => s.nodeId === "body")).toHaveLength(2);

    const serialLoop = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("each", "loop", { items: "{{ [1, 2] }}" }),
          node("body", "set", { fields: [{ key: "v", value: "{{ loop.item }}" }] }),
        ],
        edges: [edge("start", "each"), edge("each", "body", "each")],
      },
      { limits: { maxConcurrentNodes: 1 } },
    );
    expect(serialLoop.result.status).toBe("success");
    expect(serialLoop.result.output).toEqual([{ v: 1 }, { v: 2 }]);
  });

  test("skips untaken conditional branches while running parallel sibling to join", async () => {
    const { result, steps } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("branch", "if", { condition: "true" }),
        node("fast", "set", { fields: [{ key: "ok", value: "fast" }] }),
        node("dead", "set", { fields: [{ key: "ok", value: "dead" }] }),
        node("deadChild", "set", { fields: [{ key: "ok", value: "deadChild" }] }),
        node("parallel", "wait", { seconds: "0.03" }),
        node("join", "set", {
          fields: [
            { key: "fast", value: "{{ nodes.fast.ok }}" },
            { key: "waited", value: "{{ nodes.parallel.waitedSeconds }}" },
          ],
        }),
      ],
      edges: [
        edge("start", "branch"),
        edge("start", "parallel"),
        edge("branch", "fast", "true"),
        edge("branch", "dead", "false"),
        edge("dead", "deadChild"),
        edge("fast", "join"),
        edge("deadChild", "join"),
        edge("parallel", "join"),
      ],
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ fast: "fast", waited: 0.03 });
    expect(steps.map((s) => s.nodeId)).not.toContain("dead");
    expect(steps.map((s) => s.nodeId)).not.toContain("deadChild");
    expect(steps.at(-1)?.nodeId).toBe("join");
  });

  test("a fatal node error aborts sibling parallel branches without recording fake errors", async () => {
    const startedAt = Date.now();
    const { result, steps, started, ended } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("failFast", "code", { code: 'throw new Error("boom")' }),
        node("slowSibling", "wait", { seconds: "10" }),
        node("downstream", "set"),
      ],
      edges: [
        edge("start", "failFast"),
        edge("start", "slowSibling"),
        edge("slowSibling", "downstream"),
      ],
    });
    expect(result.status).toBe("error");
    expect(result.error).toEqual({ message: "boom", nodeId: "failFast" });
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(steps.map((s) => s.nodeId)).toEqual(["start", "failFast"]);
    expect(ended.length).toBe(started.length);
  });

  test("onError continue on one parallel branch lets siblings finish and join", async () => {
    const { result, byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("flaky", "code", { code: 'throw new Error("timeout")' }, "continue"),
        node("healthy", "set", { fields: [{ key: "status", value: "up" }] }),
        node("join", "set", {
          fields: [
            { key: "flaky", value: "{{ nodes.flaky.error }}" },
            { key: "healthy", value: "{{ nodes.healthy.status }}" },
          ],
        }),
      ],
      edges: [
        edge("start", "flaky"),
        edge("start", "healthy"),
        edge("flaky", "join"),
        edge("healthy", "join"),
      ],
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ flaky: "timeout", healthy: "up" });
    expect(byNode("flaky")[0]?.status).toBe("error");
  });

  test("parallel loops keep their loop variables isolated", async () => {
    const { result } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("loopA", "loop", { items: '{{ ["a1", "a2"] }}' }),
        node("waitA", "wait", { seconds: "0.02" }),
        node("readA", "set", { fields: [{ key: "v", value: "{{ loop.item }}:{{ loop.index }}" }] }),
        node("loopB", "loop", { items: '{{ ["b1", "b2"] }}' }),
        node("waitB", "wait", { seconds: "0.01" }),
        node("readB", "set", { fields: [{ key: "v", value: "{{ loop.item }}:{{ loop.index }}" }] }),
        node("join", "set", {
          fields: [
            { key: "a", value: "{{ nodes.loopA.map((r) => r.v) }}" },
            { key: "b", value: "{{ nodes.loopB.map((r) => r.v) }}" },
          ],
        }),
      ],
      edges: [
        edge("start", "loopA"),
        edge("start", "loopB"),
        edge("loopA", "waitA", "each"),
        edge("waitA", "readA"),
        edge("loopA", "join", "done"),
        edge("loopB", "waitB", "each"),
        edge("waitB", "readB"),
        edge("loopB", "join", "done"),
      ],
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({
      a: ["a1:0", "a2:1"],
      b: ["b1:0", "b2:1"],
    });
  });

  test("produces deterministic output when parallel leaf branches finish out of position order", async () => {
    const fast = node("fast", "set", { fields: [{ key: "name", value: "fast" }] });
    fast.position = { x: 200, y: 200 };
    const slow = node("slow", "wait", { seconds: "0.04" });
    slow.position = { x: 100, y: 0 };
    const start = node("start", "manual_trigger");
    start.position = { x: 0, y: 0 };
    const { result } = await run({
      nodes: [start, slow, fast],
      edges: [edge("start", "slow"), edge("start", "fast")],
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ name: "fast" });
  });

  test("loop body failure reports the failing body node error even alongside parallel branches", async () => {
    const startedAt = Date.now();
    const { result, steps } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("each", "loop", { items: "{{ [1, 2] }}" }),
        node("body", "code", { code: 'throw new Error("boom")' }),
        node("slowSibling", "wait", { seconds: "10" }),
      ],
      edges: [edge("start", "each"), edge("each", "body", "each"), edge("start", "slowSibling")],
    });
    expect(result.status).toBe("error");
    expect(result.error).toEqual({ message: "boom", nodeId: "body" });
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(steps.map((s) => s.nodeId)).toEqual(["start", "body"]);
  });

  test("nested loops inside parallel branches keep outer and inner loop scopes isolated", async () => {
    const { result } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("outerA", "loop", { items: "{{ [[1, 2], [3]] }}" }),
        node("innerA", "loop", { items: "{{ loop.item }}" }),
        node("waitA", "wait", { seconds: "0.015" }),
        node("cellA", "set", {
          fields: [{ key: "v", value: "{{ 'A' + loop.item + ':' + loop.index }}" }],
        }),
        node("rowA", "set", {
          fields: [
            { key: "items", value: "{{ nodes.innerA.map((c) => c.v) }}" },
            { key: "outerIndex", value: "{{ loop.index }}" },
          ],
        }),
        node("outerB", "loop", { items: "{{ [[4], [5, 6]] }}" }),
        node("innerB", "loop", { items: "{{ loop.item }}" }),
        node("waitB", "wait", { seconds: "0.01" }),
        node("cellB", "set", {
          fields: [{ key: "v", value: "{{ 'B' + loop.item + ':' + loop.index }}" }],
        }),
        node("rowB", "set", {
          fields: [
            { key: "items", value: "{{ nodes.innerB.map((c) => c.v) }}" },
            { key: "outerIndex", value: "{{ loop.index }}" },
          ],
        }),
        node("join", "set", {
          fields: [
            { key: "a", value: "{{ nodes.outerA }}" },
            { key: "b", value: "{{ nodes.outerB }}" },
          ],
        }),
      ],
      edges: [
        edge("start", "outerA"),
        edge("start", "outerB"),
        edge("outerA", "innerA", "each"),
        edge("innerA", "waitA", "each"),
        edge("waitA", "cellA"),
        edge("innerA", "rowA", "done"),
        edge("outerA", "join", "done"),
        edge("outerB", "innerB", "each"),
        edge("innerB", "waitB", "each"),
        edge("waitB", "cellB"),
        edge("innerB", "rowB", "done"),
        edge("outerB", "join", "done"),
      ],
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({
      a: [
        { items: ["A1:0", "A2:1"], outerIndex: 0 },
        { items: ["A3:0"], outerIndex: 1 },
      ],
      b: [
        { items: ["B4:0"], outerIndex: 0 },
        { items: ["B5:0", "B6:1"], outerIndex: 1 },
      ],
    });
  });

  test("aborting external signal cancels all in-flight parallel branches cleanly", async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 40);
    const started: string[] = [];
    const ended: string[] = [];
    const startedAt = Date.now();
    const result = await executeWorkflow({
      graph: {
        nodes: [
          node("start", "manual_trigger"),
          node("w1", "wait", { seconds: "10" }),
          node("w2", "wait", { seconds: "10" }),
          node("join", "set"),
        ],
        edges: [edge("start", "w1"), edge("start", "w2"), edge("w1", "join"), edge("w2", "join")],
      },
      triggerNodeId: "start",
      triggerPayload: {},
      secrets: {},
      host: createHost().host,
      limits: defaultLimits,
      signal: controller.signal,
      onNodeStart: (id) => started.push(id),
      onNodeEnd: (id) => ended.push(id),
      onStep: () => undefined,
    });
    expect(result.status).toBe("canceled");
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(started.sort()).toEqual(["start", "w1", "w2"]);
    expect(ended.sort()).toEqual(["start", "w1", "w2"]);
  });

  test("fail-fast aborts run_workflow children immediately", async () => {
    let childAborted = false;
    const steps: StepRecord[] = [];
    const startedAt = Date.now();
    const baseHost = createHost().host;
    const result = await executeWorkflow({
      graph: {
        nodes: [
          node("start", "manual_trigger"),
          node("failFast", "code", { code: 'throw new Error("boom")' }),
          node("child", "run_workflow", { workflowId: "wf-slow", input: "{}" }),
        ],
        edges: [edge("start", "failFast"), edge("start", "child")],
      },
      triggerNodeId: "start",
      triggerPayload: {},
      secrets: {},
      host: {
        ...baseHost,
        runWorkflow: (_workflowId, _input, childSignal) =>
          new Promise((_, reject) => {
            const onAbort = () => {
              childAborted = true;
              reject(childSignal?.reason ?? new Error("aborted"));
            };
            if (childSignal?.aborted) onAbort();
            else childSignal?.addEventListener("abort", onAbort, { once: true });
          }),
      },
      limits: defaultLimits,
      onStep: (step) => {
        steps.push(step);
      },
    });
    expect(result.status).toBe("error");
    expect(result.error).toEqual({ message: "boom", nodeId: "failFast" });
    expect(childAborted).toBe(true);
    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(steps.map((s) => s.nodeId)).toEqual(["start", "failFast"]);
  });

  test("respects maxRecordedSteps under parallel execution", async () => {
    const { result, steps } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("a", "wait", { seconds: "0.01" }),
          node("b", "wait", { seconds: "0.02" }),
          node("c", "wait", { seconds: "0.03" }),
          node("d", "wait", { seconds: "0.04" }),
        ],
        edges: [edge("start", "a"), edge("start", "b"), edge("start", "c"), edge("start", "d")],
      },
      { limits: { maxRecordedSteps: 3 } },
    );
    expect(result.status).toBe("success");
    expect(steps).toHaveLength(3);
    expect(new Set(steps.map((s) => s.seq)).size).toBe(3);
  });
});

describe("retries and timeouts", () => {
  function flakyServer(failures: number) {
    let hits = 0;
    const server = Bun.serve({
      port: 0,
      fetch: async (request) => {
        hits++;
        if (new URL(request.url).pathname === "/slow") {
          await Bun.sleep(2000);
          return Response.json({ slow: true });
        }
        return hits <= failures ? new Response("nope", { status: 503 }) : Response.json({ hits });
      },
    });
    return { server, base: `http://127.0.0.1:${server.port}`, hits: () => hits };
  }

  function callGraph(url: string, extra: Partial<GraphNode> = {}): WorkflowGraph {
    return {
      nodes: [
        node("start", "manual_trigger"),
        { ...node("call", "http_request", { url }), ...extra },
      ],
      edges: [edge("start", "call")],
    };
  }

  const allow = { limits: { allowPrivateNetwork: true } };

  test("a node that fails is tried again and its last success is used", async () => {
    const flaky = flakyServer(2);
    try {
      const { result, byNode } = await run(
        callGraph(flaky.base, { retry: { maxTries: 3, waitMs: 0 } }),
        allow,
      );
      expect(result.status).toBe("success");
      expect(result.output).toMatchObject({ body: { hits: 3 } });
      expect(byNode("call")).toHaveLength(1);
    } finally {
      flaky.server.stop(true);
    }
  });

  test("a node that keeps failing reports how many tries it made", async () => {
    const flaky = flakyServer(10);
    try {
      const { result } = await run(
        callGraph(flaky.base, { retry: { maxTries: 2, waitMs: 10 } }),
        allow,
      );
      expect(result.status).toBe("error");
      expect(result.error?.message).toContain("failed after 2 tries");
      expect(flaky.hits()).toBe(2);
    } finally {
      flaky.server.stop(true);
    }
  });

  test("a node without retry is tried once", async () => {
    const flaky = flakyServer(1);
    try {
      const { result } = await run(callGraph(flaky.base), allow);
      expect(result.status).toBe("error");
      expect(flaky.hits()).toBe(1);
    } finally {
      flaky.server.stop(true);
    }
  });

  test("a node that runs past its timeout fails and can continue", async () => {
    const flaky = flakyServer(0);
    try {
      const { result, byNode } = await run(
        callGraph(`${flaky.base}/slow`, { timeoutMs: 1000, onError: "continue" }),
        allow,
      );
      expect(result.status).toBe("success");
      expect(byNode("call")[0]?.error).toContain("timed out after 1 second");
    } finally {
      flaky.server.stop(true);
    }
  });

  test("canceling the run stops the wait between tries", async () => {
    const flaky = flakyServer(10);
    const controller = new AbortController();
    try {
      setTimeout(() => controller.abort(), 100);
      const started = Date.now();
      const { result } = await run(
        callGraph(flaky.base, { retry: { maxTries: 5, waitMs: 5000 } }),
        { ...allow, signal: controller.signal },
      );
      expect(result.status).toBe("canceled");
      expect(Date.now() - started).toBeLessThan(2000);
    } finally {
      flaky.server.stop(true);
    }
  });
});

describe("error output and stop and error", () => {
  test("a failing node with an error output follows only the error branch", async () => {
    const { result, byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("js", "code", { code: 'throw new Error("boom")' }, "errorOutput"),
        node("ok", "set", { fields: [{ key: "path", value: "ok" }] }),
        node("bad", "set", { fields: [{ key: "seen", value: "{{ nodes.js.error }}" }] }),
      ],
      edges: [edge("start", "js"), edge("js", "ok"), edge("js", "bad", "error")],
    });
    expect(result.status).toBe("success");
    expect(result.output).toEqual({ seen: "boom" });
    expect(byNode("ok")).toHaveLength(0);
  });

  test("a succeeding node with an error output follows its normal output", async () => {
    const { result, byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("js", "code", { code: "return 1" }, "errorOutput"),
        node("ok", "set", { fields: [{ key: "path", value: "ok" }] }),
        node("bad", "set", { fields: [{ key: "path", value: "bad" }] }),
      ],
      edges: [edge("start", "js"), edge("js", "ok"), edge("js", "bad", "error")],
    });
    expect(result.output).toEqual({ path: "ok" });
    expect(byNode("bad")).toHaveLength(0);
  });

  test("stop and error fails the run with its message", async () => {
    const { result } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("stop", "stop_and_error", { message: "No customer for {{ trigger.id }}" }),
        ],
        edges: [edge("start", "stop")],
      },
      { payload: { id: 7 } },
    );
    expect(result.status).toBe("error");
    expect(result.error).toEqual({ message: "No customer for 7", nodeId: "stop" });
  });
});

describe("if conditions", () => {
  const build = (config: Record<string, JsonValue>): WorkflowGraph => ({
    nodes: [
      node("start", "manual_trigger"),
      node("check", "if", config),
      node("yes", "set", { fields: [{ key: "hit", value: "yes" }] }),
      node("no", "set", { fields: [{ key: "hit", value: "no" }] }),
    ],
    edges: [edge("start", "check"), edge("check", "yes", "true"), edge("check", "no", "false")],
  });
  const conditions = [
    { id: "a", left: "{{ trigger.amount }}", type: "number", operator: "gt", right: "10" },
    { id: "b", left: "{{ trigger.plan }}", type: "string", operator: "equals", right: "PRO" },
  ];

  test("a saved If with only a condition still runs as an expression", async () => {
    const { result, byNode } = await run(build({ condition: "{{ trigger.amount > 10 }}" }), {
      payload: { amount: 20 },
    });
    expect(result.output).toEqual({ hit: "yes" });
    expect(byNode("check")[0]).toMatchObject({
      input: { condition: true },
      output: { result: true },
    });
  });

  test("joins typed conditions with AND or OR", async () => {
    const payload = { amount: 20, plan: "free" };
    const all = await run(build({ mode: "conditions", conditions }), { payload });
    expect(all.result.output).toEqual({ hit: "no" });
    expect(all.byNode("check")[0]?.input).toEqual({
      combinator: "and",
      conditions: [
        { left: 20, operator: "number.gt", right: "10", result: true },
        { left: "free", operator: "string.equals", right: "PRO", result: false },
      ],
    });
    const any = await run(build({ mode: "conditions", combinator: "or", conditions }), { payload });
    expect(any.result.output).toEqual({ hit: "yes" });
  });

  test("ignores case and converts types only when asked to", async () => {
    const payload = { amount: "20", plan: "pro" };
    const strict = await run(build({ mode: "conditions", conditions }), { payload });
    expect(strict.result.error?.message).toContain("Condition 1 needs a number");
    const loose = await run(
      build({ mode: "conditions", conditions, looseTypes: "yes", caseSensitive: "no" }),
      { payload },
    );
    expect(loose.result.output).toEqual({ hit: "yes" });
  });

  test("runs a regex condition", async () => {
    const regex = [
      { id: "a", left: "{{ trigger.plan }}", type: "string", operator: "regex", right: "^pr[o0]$" },
    ];
    const { result } = await run(build({ mode: "conditions", conditions: regex }), {
      payload: { plan: "pro" },
    });
    expect(result.output).toEqual({ hit: "yes" });
  });
});

describe("switch modes", () => {
  const targets = ["a", "b", "other"].map((id) =>
    node(id, "storage", { operation: "increment", key: id }),
  );
  const build = (config: Record<string, JsonValue>, handles: string[]): WorkflowGraph => ({
    nodes: [node("start", "manual_trigger"), node("route", "switch", config), ...targets],
    edges: [
      edge("start", "route"),
      edge("route", "a", handles[0]),
      edge("route", "b", handles[1]),
      edge("route", "other", "default"),
    ],
  });
  const rules: JsonValue = [
    {
      id: "big",
      name: "Big order",
      conditions: [
        { id: "1", left: "{{ trigger.amount }}", type: "number", operator: "gte", right: "100" },
      ],
    },
    {
      id: "paid",
      conditions: [
        {
          id: "1",
          left: "{{ trigger.status }}",
          type: "string",
          operator: "equals",
          right: "paid",
        },
      ],
    },
  ];
  const ran = (outcome: Awaited<ReturnType<typeof run>>) =>
    ["a", "b", "other"].filter((id) => outcome.byNode(id).length > 0);

  test("a saved Switch without a mode keeps its output shape", async () => {
    const config = { value: "{{ trigger.type }}", cases: [{ id: "c1", value: "order" }] };
    const hit = await run(build(config, ["c1", "c2"]), { payload: { type: "order" } });
    expect(hit.byNode("route")[0]?.output).toEqual({ value: "order", matched: "c1" });
    const miss = await run(build(config, ["c1", "c2"]), { payload: { type: "x" } });
    expect(miss.byNode("route")[0]?.output).toEqual({ value: "x", matched: "default" });
    expect(ran(miss)).toEqual(["other"]);
  });

  test("rules send to the first rule that matches", async () => {
    const config = { mode: "rules", rules };
    const both = await run(build(config, ["big", "paid"]), {
      payload: { amount: 150, status: "paid" },
    });
    expect(ran(both)).toEqual(["a"]);
    expect(both.byNode("route")[0]?.output).toEqual({ matched: "big" });
    const second = await run(build(config, ["big", "paid"]), {
      payload: { amount: 5, status: "paid" },
    });
    expect(ran(second)).toEqual(["b"]);
    const none = await run(build(config, ["big", "paid"]), {
      payload: { amount: 5, status: "open" },
    });
    expect(ran(none)).toEqual(["other"]);
    expect(none.byNode("route")[0]?.input).toMatchObject({
      rules: [
        { name: "Big order", result: false },
        { name: "Rule 2", result: false },
      ],
    });
  });

  test("rules can send to every output that matches", async () => {
    const config = { mode: "rules", rules, matching: "all" };
    const both = await run(build(config, ["big", "paid"]), {
      payload: { amount: 150, status: "paid" },
    });
    expect(ran(both)).toEqual(["a", "b"]);
    expect(both.byNode("route")[0]?.output).toEqual({ matched: "big", outputs: ["big", "paid"] });
  });

  test("value mode can send to every case that matches", async () => {
    const config = {
      value: "{{ trigger.type }}",
      matching: "all",
      cases: [
        { id: "c1", value: "order" },
        { id: "c2", value: "{{ 'ord' + 'er' }}" },
      ],
    };
    const both = await run(build(config, ["c1", "c2"]), { payload: { type: "order" } });
    expect(ran(both)).toEqual(["a", "b"]);
  });

  test("without a fallback nothing runs when nothing matches", async () => {
    const config = { mode: "rules", rules, fallback: "none" };
    const none = await run(build(config, ["big", "paid"]), {
      payload: { amount: 5, status: "open" },
    });
    expect(none.result.status).toBe("success");
    expect(ran(none)).toEqual([]);
    expect(none.byNode("route")[0]?.output).toEqual({ matched: null });
  });

  test("an expression picks the output by number", async () => {
    const config = { mode: "expression", output: "{{ trigger.amount > 100 ? 1 : 0 }}" };
    const second = await run(build(config, ["0", "1"]), { payload: { amount: 150 } });
    expect(ran(second)).toEqual(["b"]);
    expect(second.byNode("route")[0]?.output).toEqual({ value: 1, matched: "1" });
    const outside = await run(build({ ...config, output: "{{ 7 }}" }, ["0", "1"]));
    expect(ran(outside)).toEqual(["other"]);
  });
});

describe("loop batches, until and stop", () => {
  test("a batch size sends several items to each pass", async () => {
    const { result, byNode } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("each", "loop", { items: "{{ [1, 2, 3, 4, 5] }}", batchSize: "2" }),
          node("sum", "set", {
            fields: [
              { key: "total", value: "{{ loop.items.reduce((sum, item) => sum + item, 0) }}" },
              { key: "first", value: "{{ loop.item }}" },
              { key: "pass", value: "{{ loop.index }}" },
            ],
          }),
        ],
        edges: [edge("start", "each"), edge("each", "sum", "each")],
      },
      { limits: { maxLoopIterations: 3 } },
    );
    expect(result.status).toBe("success");
    expect(byNode("each")[0]?.input).toEqual({ items: [1, 2, 3, 4, 5], batchSize: 2 });
    expect(byNode("each")[0]?.output).toEqual([
      { total: 3, first: 1, pass: 0 },
      { total: 7, first: 3, pass: 1 },
      { total: 5, first: 5, pass: 2 },
    ]);
  });

  test("a loop without a batch size also has loop.items and keeps its input", async () => {
    const { byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("each", "loop", { items: "{{ [7, 8] }}" }),
        node("row", "set", { fields: [{ key: "items", value: "{{ loop.items }}" }] }),
      ],
      edges: [edge("start", "each"), edge("each", "row", "each")],
    });
    expect(byNode("each")[0]?.input).toEqual({ items: [7, 8] });
    expect(byNode("each")[0]?.output).toEqual([{ items: [7] }, { items: [8] }]);
  });

  test("rejects a batch size that is not a whole number", async () => {
    const { result } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("each", "loop", { items: "{{ [1] }}", batchSize: "0" }),
      ],
      edges: [edge("start", "each")],
    });
    expect(result.error?.message).toContain("Batch size must be a whole number");
  });

  test("repeats until the condition is true", async () => {
    const { result, byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("poll", "loop", { mode: "until", until: "{{ nodes.count >= 3 }}", maxPasses: "10" }),
        node("count", "storage", { operation: "increment", key: "tries" }),
        node("after", "set", { fields: [{ key: "passes", value: "{{ nodes.poll.length }}" }] }),
      ],
      edges: [edge("start", "poll"), edge("poll", "count", "each"), edge("poll", "after", "done")],
    });
    expect(result.output).toEqual({ passes: 3 });
    expect(byNode("poll")[0]?.output).toEqual([1, 2, 3]);
  });

  test("stops at the maximum passes and repeats a set number of times without a condition", async () => {
    const graph = (config: Record<string, JsonValue>): WorkflowGraph => ({
      nodes: [
        node("start", "manual_trigger"),
        node("poll", "loop", { mode: "until", ...config }),
        node("count", "set", { fields: [{ key: "pass", value: "{{ loop.index }}" }] }),
      ],
      edges: [edge("start", "poll"), edge("poll", "count", "each")],
    });
    const never = await run(graph({ until: "{{ false }}", maxPasses: "4" }));
    expect(never.byNode("count")).toHaveLength(4);
    const fixed = await run(graph({ maxPasses: "{{ 1 + 1 }}" }));
    expect(fixed.byNode("poll")[0]?.output).toEqual([{ pass: 0 }, { pass: 1 }]);
    const tooMany = await run(graph({ maxPasses: "5000" }));
    expect(tooMany.result.error?.message).toContain("at most 1000");
  });

  test("a Stop Loop node ends the loop after the current pass", async () => {
    const { result, byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("each", "loop", { items: "{{ [1, 2, 3, 4] }}" }),
        node("found", "if", { condition: "{{ loop.item === 2 }}" }),
        node("stop", "stop_loop"),
        node("seen", "storage", { operation: "increment", key: "seen" }),
        node("after", "set", { fields: [{ key: "passes", value: "{{ nodes.each.length }}" }] }),
      ],
      edges: [
        edge("start", "each"),
        edge("each", "found", "each"),
        edge("each", "seen", "each"),
        edge("found", "stop", "true"),
        edge("each", "after", "done"),
      ],
    });
    expect(result.output).toEqual({ passes: 2 });
    expect(byNode("seen")).toHaveLength(2);
    expect(byNode("stop")).toHaveLength(1);
  });

  test("a Stop Loop node in a nested loop ends only the inner loop", async () => {
    const { byNode } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("outer", "loop", { items: "{{ [1, 2] }}" }),
        node("inner", "loop", { items: "{{ [1, 2, 3] }}" }),
        node("cell", "set", { fields: [{ key: "v", value: "{{ loop.item }}" }] }),
        node("stop", "stop_loop"),
      ],
      edges: [
        edge("start", "outer"),
        edge("outer", "inner", "each"),
        edge("inner", "cell", "each"),
        edge("cell", "stop"),
      ],
    });
    expect(byNode("cell")).toHaveLength(2);
    expect(byNode("inner")).toHaveLength(2);
  });

  test("a wait inside a batched until loop resumes in the same pass", async () => {
    const mock = createHost();
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("poll", "loop", { mode: "until", until: "{{ nodes.count >= 3 }}", maxPasses: "5" }),
        node("count", "storage", { operation: "increment", key: "tries" }),
        node("gate", "if", { condition: "{{ loop.index === 1 }}" }),
        node("pause", "wait", { resume: "webhook" }),
        node("stop", "stop_loop"),
        node("end", "set", { fields: [{ key: "passes", value: "{{ nodes.poll.length }}" }] }),
      ],
      edges: [
        edge("start", "poll"),
        edge("poll", "count", "each"),
        edge("count", "gate"),
        edge("gate", "pause", "true"),
        edge("poll", "end", "done"),
      ],
    };
    const first = await run(graph, { mock });
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    const saved = JSON.parse(
      JSON.stringify({ journal: first.result.journal, wait: first.result.wait }),
    ) as Pick<ResumeInput, "journal" | "wait">;
    expect(saved.journal.loops.poll).toMatchObject({ decided: 1, plan: { mode: "until" } });
    const second = await run(graph, {
      mock,
      steps: first.steps,
      resume: { ...saved, payload: { resumedBy: "webhook", data: { method: "POST" } } },
    });
    expect(second.result.output).toEqual({ passes: 3 });
    expect(mock.store.get("tries")).toBe(3);
  });

  test("a regex that fails does not put the tested text in the step error", async () => {
    const { result } = await run(
      {
        nodes: [
          node("start", "manual_trigger"),
          node("check", "if", {
            mode: "conditions",
            conditions: [
              {
                id: "a",
                left: "{{ trigger.body }}",
                type: "string",
                operator: "regex",
                right: "(",
              },
            ],
          }),
        ],
        edges: [edge("start", "check")],
      },
      { payload: { body: "secret-text ".repeat(2000) } },
    );
    expect(result.error?.message).toContain("Condition 1 has a regex that could not run");
    expect(result.error?.message).not.toContain("secret-text");
    expect(result.error?.message.length).toBeLessThan(500);
  });

  test("an until loop that ended is not checked again after a later wait", async () => {
    const mock = createHost();
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("poll", "loop", {
          mode: "until",
          until: "{{ nodes.count >= 2 }}",
          maxPasses: "5",
        }),
        node("count", "storage", { operation: "increment", key: "tries" }),
        node("gate", "wait", { resume: "webhook" }),
        node("end", "set", { fields: [{ key: "passes", value: "{{ nodes.poll.length }}" }] }),
      ],
      edges: [
        edge("start", "poll"),
        edge("poll", "count", "each"),
        edge("poll", "gate", "done"),
        edge("gate", "end"),
      ],
    };
    const first = await run(graph, { mock });
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    const saved = JSON.parse(
      JSON.stringify({ journal: first.result.journal, wait: first.result.wait }),
    ) as Pick<ResumeInput, "journal" | "wait">;
    expect(saved.journal.loops.poll).toMatchObject({ decided: 1, ended: 1 });
    const plan = saved.journal.loops.poll!.plan;
    if (plan?.mode !== "until") throw new Error("The loop did not save its plan.");
    plan.until = "{{ false }}";
    const second = await run(graph, {
      mock,
      steps: first.steps,
      resume: { ...saved, payload: { resumedBy: "webhook", data: { method: "POST" } } },
    });
    expect(second.result.output).toEqual({ passes: 2 });
    expect(mock.store.get("tries")).toBe(2);
  });

  test("a loop saved before batches existed resumes one item at a time", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        node("each", "loop", { items: "{{ [1, 2, 3] }}" }),
        node("gate", "if", { condition: "{{ loop.item === 2 }}" }),
        node("pause", "wait", { resume: "webhook" }),
      ],
      edges: [edge("start", "each"), edge("each", "gate", "each"), edge("gate", "pause", "true")],
    };
    const first = await run(graph);
    if (first.result.status !== "waiting") throw new Error("The run did not pause.");
    const saved = JSON.parse(
      JSON.stringify({ journal: first.result.journal, wait: first.result.wait }),
    ) as Pick<ResumeInput, "journal" | "wait">;
    delete saved.journal.loops.each!.plan;
    const second = await run(graph, {
      mock: first,
      steps: first.steps,
      resume: { ...saved, payload: { resumedBy: "webhook", data: { method: "POST" } } },
    });
    expect(second.result.status).toBe("success");
    expect(second.byNode("gate")).toHaveLength(3);
  });
});
