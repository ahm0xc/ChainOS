import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { executeWorkflow } from "../../execute.ts";
import type { GraphEdge, GraphNode, JsonValue, WorkflowGraph } from "../../graph.ts";
import { runSingleNode } from "../../run-single-node.ts";
import { toolParametersOf, toolSchemaOf } from "../../tools.ts";
import { defaultLimits } from "../../types.ts";
import type { EngineHost, StepRecord } from "../../types.ts";
import { validateGraph } from "../../validate.ts";
import type { InstalledPlugin } from "../contract.ts";
import { toolResultText } from "./agent.ts";

type ChatRequest = { messages: JsonValue[]; tools?: JsonValue[]; model: string };
type Reply = (request: ChatRequest) => JsonValue;

let server: ReturnType<typeof Bun.serve>;
let replies: Reply[] = [];
let requests: ChatRequest[] = [];
let flakyCalls = 0;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const url = new URL(request.url);
      if (url.pathname === "/v1/models") return Response.json({ data: [{ id: "m" }] });
      if (url.pathname === "/flaky") {
        flakyCalls++;
        return flakyCalls === 1
          ? Response.json({ error: "busy" }, { status: 503 })
          : Response.json({ ok: true });
      }
      const body = (await request.json()) as ChatRequest;
      requests.push(body);
      const reply = replies.shift();
      if (!reply)
        return Response.json({ error: { message: "No reply scripted." } }, { status: 500 });
      return Response.json(reply(body));
    },
  });
});

afterAll(() => {
  server.stop(true);
});

beforeEach(() => {
  replies = [];
  requests = [];
  flakyCalls = 0;
});

function answer(text: string): Reply {
  return () => ({
    model: "test-model",
    choices: [{ finish_reason: "stop", message: { role: "assistant", content: text } }],
    usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
  });
}

function callTools(...calls: { name: string; args: JsonValue | string }[]): Reply {
  return () => ({
    model: "test-model",
    choices: [
      {
        finish_reason: "tool_calls",
        message: {
          role: "assistant",
          content: null,
          tool_calls: calls.map((call, index) => ({
            id: `call_${index}`,
            type: "function",
            function: {
              name: call.name,
              arguments: typeof call.args === "string" ? call.args : JSON.stringify(call.args),
            },
          })),
        },
      },
    ],
    usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
  });
}

const installed: InstalledPlugin = {
  id: "model_1",
  plugin: "ai_agent",
  type: "model",
  name: "Test model",
  values: { provider: "custom", baseUrl: "", apiKey: "sk-test-secret-key" },
};

function installedPlugins() {
  return {
    model_1: { ...installed, values: { ...installed.values, baseUrl: `${baseUrl()}/v1` } },
  };
}

function baseUrl() {
  return `http://127.0.0.1:${server.port}`;
}

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function edge(source: string, target: string, sourceHandle = "out"): GraphEdge {
  return { id: `${source}:${sourceHandle}:${target}`, source, sourceHandle, target };
}

function agent(config: Record<string, JsonValue> = {}) {
  return node("agent_1", "ai_agent.agent", {
    plugin: "model_1",
    model: "test-model",
    prompt: "{{ trigger.question }}",
    ...config,
  });
}

const weatherTool = node("weather", "code", {
  code: 'return { city: fromAI("city", "The city to look up"), degrees: 21 }',
});

function agentGraph(config: Record<string, JsonValue> = {}): WorkflowGraph {
  return {
    nodes: [
      node("start", "manual_trigger"),
      agent(config),
      weatherTool,
      node("after", "set", { mode: "json", json: '{ "answer": "{{ nodes.agent_1.text }}" }' }),
    ],
    edges: [
      edge("start", "agent_1"),
      edge("agent_1", "weather", "tools"),
      edge("agent_1", "after"),
    ],
  };
}

function createHost() {
  const store = new Map<string, JsonValue>();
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
    runWorkflow: async () => ({ output: null }),
    respond: () => {},
  };
  return { host, store };
}

async function run(graph: WorkflowGraph, host = createHost().host, question = "Weather in Oslo?") {
  const steps: StepRecord[] = [];
  const result = await executeWorkflow({
    graph,
    triggerNodeId: "start",
    triggerPayload: { question },
    secrets: {},
    installedPlugins: installedPlugins(),
    host,
    limits: { ...defaultLimits, allowPrivateNetwork: true },
    onStep: (step) => {
      steps.push(step);
    },
  });
  return { result, steps };
}

function outputOf(steps: StepRecord[], nodeId: string) {
  return steps.find((step) => step.nodeId === nodeId)?.output as Record<string, JsonValue>;
}

describe("ai agent", () => {
  test("calls a connected node as a tool with the arguments the model chose", async () => {
    replies = [callTools({ name: "weather", args: { city: "Oslo" } }), answer("It is 21 degrees.")];
    const { result, steps } = await run(agentGraph());

    expect(result.status).toBe("success");
    expect(result.output).toEqual({ answer: "It is 21 degrees." });
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "weather", "agent_1", "after"]);
    expect(outputOf(steps, "weather")).toEqual({ city: "Oslo", degrees: 21 });

    const agentOutput = outputOf(steps, "agent_1");
    expect(agentOutput.steps).toEqual([
      {
        tool: "weather",
        args: { city: "Oslo" },
        output: { city: "Oslo", degrees: 21 },
        error: null,
      },
    ]);
    expect(agentOutput.turns).toBe(2);
    expect(agentOutput.usage).toEqual({ promptTokens: 30, completionTokens: 13, totalTokens: 43 });

    expect(requests[0]?.tools).toEqual([
      {
        type: "function",
        function: {
          name: "weather",
          description: "Code. Run JavaScript and return a value.",
          parameters: {
            type: "object",
            properties: { city: { type: "string", description: "The city to look up" } },
            required: ["city"],
          },
        },
      },
    ]);
    const second = requests[1]!.messages;
    expect(second.at(-1)).toEqual({
      role: "tool",
      tool_call_id: "call_0",
      content: '{"city":"Oslo","degrees":21}',
    });
  });

  test("uses the tool description given on the agent", async () => {
    replies = [answer("Hi.")];
    await run(
      agentGraph({ toolDescriptions: [{ key: "weather", value: "Look up the weather." }] }),
    );
    const tools = requests[0]?.tools as { function: { description: string } }[];
    expect(tools[0]?.function.description).toBe("Look up the weather.");
  });

  test("tool nodes do not run unless the agent calls them", async () => {
    replies = [answer("No tools needed.")];
    const { result, steps } = await run(agentGraph());
    expect(result.status).toBe("success");
    expect(steps.map((step) => step.nodeId)).toEqual(["start", "agent_1", "after"]);
    expect(requests[0]?.messages).toEqual([{ role: "user", content: "Weather in Oslo?" }]);
  });

  test("a failing tool hands its error to the model instead of failing the run", async () => {
    const graph = agentGraph();
    graph.nodes[2] = node("weather", "code", { code: 'throw new Error("Service down")' });
    replies = [callTools({ name: "weather", args: { city: "Oslo" } }), answer("Try later.")];
    const { result, steps } = await run(graph);

    expect(result.status).toBe("success");
    expect(steps.find((step) => step.nodeId === "weather")?.status).toBe("error");
    expect(requests[1]!.messages.at(-1)).toMatchObject({
      role: "tool",
      content: JSON.stringify({ error: "Service down" }),
    });
  });

  test("a tool node retries on failure when it has retries set", async () => {
    const graph = agentGraph();
    graph.nodes[2] = {
      ...node("weather", "http_request", { url: `${baseUrl()}/flaky`, method: "GET" }),
      retry: { maxTries: 2, waitMs: 0 },
    };
    replies = [callTools({ name: "weather", args: {} }), answer("Worked.")];
    const { result, steps } = await run(graph);

    expect(result.status).toBe("success");
    expect(flakyCalls).toBe(2);
    expect(outputOf(steps, "agent_1").steps).toMatchObject([{ tool: "weather", error: null }]);
  });

  test("unknown tools and broken arguments are reported back to the model", async () => {
    replies = [
      callTools({ name: "nope", args: {} }, { name: "weather", args: "{not json" }),
      answer("Done."),
    ];
    const { result } = await run(agentGraph());
    expect(result.status).toBe("success");
    const [unknown, broken] = requests[1]!.messages.slice(-2) as { content: string }[];
    expect(unknown?.content).toContain("There is no tool called nope. The tools are: weather.");
    expect(broken?.content).toContain("not a JSON object");
  });

  test("stops with a clear error when the agent runs out of steps", async () => {
    replies = [
      callTools({ name: "weather", args: { city: "Oslo" } }),
      callTools({ name: "weather", args: { city: "Bergen" } }),
    ];
    const { result } = await run(agentGraph({ maxSteps: "2" }));
    expect(result.status).toBe("error");
    expect(result.error?.message).toContain("used all 2 steps");
  });

  test("remembers the conversation across runs that share a memory key", async () => {
    const { host, store } = createHost();
    const graph = agentGraph({ memoryKey: "chat-1" });
    replies = [answer("Hello Dana.")];
    await run(graph, host, "I am Dana.");
    replies = [answer("You are Dana.")];
    const { steps } = await run(graph, host, "Who am I?");

    expect(requests[1]?.messages).toEqual([
      { role: "user", content: "I am Dana." },
      { role: "assistant", content: "Hello Dana." },
      { role: "user", content: "Who am I?" },
    ]);
    expect(outputOf(steps, "agent_1").memory).toEqual({ key: "chat-1", messages: 4 });
    expect(store.has("ai_agent:memory:chat-1")).toBe(true);
  });

  test("an agent can be a tool of another agent", async () => {
    const graph: WorkflowGraph = {
      nodes: [
        node("start", "manual_trigger"),
        agent(),
        node("helper", "ai_agent.agent", {
          plugin: "model_1",
          model: "test-model",
          prompt: '{{ fromAI("task", "What the helper should do") }}',
        }),
        weatherTool,
      ],
      edges: [
        edge("start", "agent_1"),
        edge("agent_1", "helper", "tools"),
        edge("helper", "weather", "tools"),
      ],
    };
    replies = [
      callTools({ name: "helper", args: { task: "Check Oslo" } }),
      callTools({ name: "weather", args: { city: "Oslo" } }),
      answer("Oslo is 21 degrees."),
      answer("The helper says 21 degrees."),
    ];
    const { result, steps } = await run(graph);
    expect(result.status).toBe("success");
    expect(requests[1]?.messages).toEqual([{ role: "user", content: "Check Oslo" }]);
    expect(outputOf(steps, "agent_1").text).toBe("The helper says 21 degrees.");
  });

  test("a node test of the agent can call its tools", async () => {
    replies = [callTools({ name: "weather", args: { city: "Oslo" } }), answer("21 degrees.")];
    const result = await runSingleNode({
      graph: agentGraph(),
      nodeId: "agent_1",
      scope: { trigger: { question: "Weather?" }, nodes: {}, loop: null },
      secrets: {},
      installedPlugins: installedPlugins(),
      host: createHost().host,
      limits: { ...defaultLimits, allowPrivateNetwork: true },
    });
    expect(result.status).toBe("success");
    expect((result.output as Record<string, JsonValue>).steps).toEqual([
      {
        tool: "weather",
        args: { city: "Oslo" },
        output: { city: "Oslo", degrees: 21 },
        error: null,
      },
    ]);
  });

  test("fromAI outside an agent uses its default or explains itself", async () => {
    const test = (code: string) =>
      runSingleNode({
        graph: { nodes: [node("start", "manual_trigger"), node("c", "code", { code })], edges: [] },
        nodeId: "c",
        scope: { trigger: null, nodes: {}, loop: null },
        secrets: {},
        host: createHost().host,
        limits: defaultLimits,
      });
    expect((await test('return fromAI("city", "", "string", "Oslo")')).output).toBe("Oslo");
    expect((await test('return fromAI("city")')).error).toContain(
      "only has a value when an AI Agent calls this node as a tool",
    );
  });

  test("the API key is hidden from the recorded steps", async () => {
    replies = [answer("sk-test-secret-key")];
    const { steps } = await run(agentGraph());
    expect(JSON.stringify(steps)).not.toContain("sk-test-secret-key");
  });
});

describe("tool parameters", () => {
  test("reads names, descriptions, types and defaults from fromAI calls", () => {
    const parameters = toolParametersOf({
      to: '{{ fromAI("to", "Who gets the email") }}',
      nested: [{ value: "{{ fromAI('count', 'How many', 'number') }}" }],
      body: '{{ fromAI("body", "The text, with \\"quotes\\"", "string", "Hello") }}',
      again: '{{ fromAI("to") }}',
    });
    expect(parameters).toEqual([
      { name: "to", description: "Who gets the email", type: "string", optional: false },
      { name: "count", description: "How many", type: "number", optional: false },
      { name: "body", description: 'The text, with "quotes"', type: "string", optional: true },
    ]);
    expect(toolSchemaOf(parameters)).toEqual({
      type: "object",
      properties: {
        to: { type: "string", description: "Who gets the email" },
        count: { type: "number", description: "How many" },
        body: { type: "string", description: 'The text, with "quotes"' },
      },
      required: ["to", "count"],
    });
  });

  test("long tool results are cut short for the model", () => {
    const text = toolResultText({ output: "x".repeat(30_000), error: null });
    expect(text.length).toBeLessThan(20_100);
    expect(text).toContain("30000 characters in all");
  });
});

describe("tool validation", () => {
  const messages = (graph: WorkflowGraph) => validateGraph(graph).map((issue) => issue.message);

  test("a valid agent graph has no issues", () => {
    expect(messages(agentGraph())).toEqual([]);
  });

  test("a tool cannot lead to another node or be reached from the normal flow", () => {
    const graph = agentGraph();
    graph.edges.push(edge("weather", "after"), edge("start", "weather"));
    expect(messages(graph)).toEqual([
      "weather: A tool can only be connected to an agent's Tools output.",
      "weather: A tool cannot lead to another node, because its result goes back to the agent. Connect the next node to the agent's Done output.",
    ]);
  });

  test("loops and nodes that pause cannot be tools", () => {
    const graph = agentGraph();
    graph.nodes.push(node("loop_1", "loop"), node("wait_1", "wait"));
    graph.edges.push(edge("agent_1", "loop_1", "tools"), edge("agent_1", "wait_1", "tools"));
    expect(messages(graph)).toEqual([
      "loop_1: A Loop cannot be an agent's tool.",
      "wait_1: Wait pauses the run, so it cannot be an agent's tool.",
    ]);
  });
});
