import { describe, expect, test } from "bun:test";

import { executeWorkflow } from "./execute.ts";
import type { GraphEdge, GraphNode, JsonValue, NodeType, WorkflowGraph } from "./graph.ts";
import { assertPublicUrl, isPrivateAddress } from "./network-guard.ts";
import { defaultLimits } from "./types.ts";
import type { EngineHost, EngineLimits, StepRecord, WebhookResponse } from "./types.ts";

let column = 0;

function node(
  id: string,
  type: NodeType,
  config: Record<string, JsonValue> = {},
  onError: "stop" | "continue" = "stop",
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
      return { from: workflowId, input };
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
  } = {},
) {
  const steps: StepRecord[] = [];
  const started: string[] = [];
  const mock = createHost();
  const result = await executeWorkflow({
    graph,
    triggerNodeId: extra.triggerNodeId ?? "start",
    triggerPayload: extra.payload ?? {},
    secrets: extra.secrets ?? {},
    host: mock.host,
    limits: { ...defaultLimits, ...extra.limits },
    signal: extra.signal,
    onNodeStart: (id) => started.push(id),
    onStep: (step) => {
      steps.push(step);
    },
  });
  const byNode = (id: string) => steps.filter((step) => step.nodeId === id);
  return { result, steps, started, byNode, ...mock };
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
    const { result } = await run({
      nodes: [node("start", "manual_trigger"), node("pause", "wait", { seconds: "301" })],
      edges: [edge("start", "pause")],
    });
    expect(result.error?.message).toContain("at most 300 seconds");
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
