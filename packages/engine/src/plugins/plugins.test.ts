import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { z } from "zod";

import { executeWorkflow } from "../execute.ts";
import type { GraphEdge, GraphNode, JsonValue, WorkflowGraph } from "../graph.ts";
import { defaultLimits } from "../types.ts";
import type { EngineHost, StepRecord } from "../types.ts";
import { validateGraph } from "../validate.ts";
import { createPluginHttp, isHostAllowed } from "./context.ts";
import { definePlugin } from "./contract.ts";
import type { InstalledPlugin } from "./contract.ts";
import { corePlugin } from "./core/index.ts";
import { bytesOfText, isFileValue, readAll, textOfBytes } from "./files.ts";
import type { FileStore } from "./files.ts";
import { createRegistry } from "./registry.ts";

let server: ReturnType<typeof Bun.serve>;
let base = "";

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) =>
      Response.json({
        auth: request.headers.get("authorization"),
        body: await request.text(),
      }),
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
});

const fixturePlugin = definePlugin({
  id: "fixture",
  name: "Fixture",
  description: "A plugin used only by these tests.",
  icon: "Flask",
  hosts: ["127.0.0.1"],
  installs: {
    account: {
      label: "Fixture account",
      setupGuide: "/general/plugins/fixture/#set-up",
      setup: { steps: [{ title: "Copy the token", body: "Copy it from the fixture." }] },
      fields: [{ kind: "secret", name: "token", label: "Token" }],
    },
  },
  actions: {
    send: {
      label: "Send",
      description: "Post a message with the account token.",
      keyPrefix: "send",
      install: "account",
      config: z.object({ text: z.string().default(""), url: z.string().default("") }),
      fields: [{ kind: "text", name: "text", label: "Text" }],
      run: async ({ config, installed, http }) => {
        const response = await http.request({
          method: "POST",
          url: config.url,
          headers: { Authorization: `Bearer ${installed?.token}` },
          json: { text: config.text, token: installed?.token ?? "" },
        });
        return { output: response.body };
      },
    },
    make_file: {
      label: "Make File",
      description: "Turn text into a file.",
      keyPrefix: "make_file",
      config: z.object({ text: z.string().default("") }),
      fields: [],
      run: async ({ config, files }) => ({
        output: {
          file: await files.create({
            name: "note.txt",
            mimeType: "text/plain",
            bytes: bytesOfText(config.text),
          }),
        },
      }),
    },
    read_file: {
      label: "Read File",
      description: "Turn a file back into text.",
      keyPrefix: "read_file",
      config: z.object({ file: z.json().default(null) }),
      fields: [],
      run: async ({ config, files, limits }) => {
        if (!isFileValue(config.file)) throw new Error("Pass a file.");
        return { output: textOfBytes(await files.bytes(config.file, limits.maxFileBytes)) };
      },
    },
    remember: {
      label: "Remember",
      description: "Store a value.",
      keyPrefix: "remember",
      config: z.object({ key: z.string().default(""), value: z.string().default("") }),
      fields: [],
      run: async ({ config, storage }) => {
        await storage.set(config.key, config.value);
        return { output: await storage.get(config.key) };
      },
    },
  },
});

const registry = createRegistry([corePlugin, fixturePlugin]);

const installed: InstalledPlugin = {
  id: "conn_1",
  plugin: "fixture",
  type: "account",
  name: "Main account",
  values: { token: "fixture-token-12345" },
};

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function edge(source: string, target: string): GraphEdge {
  return { id: `${source}:out:${target}`, source, sourceHandle: "out", target };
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

async function run(graph: WorkflowGraph, installedPlugins: Record<string, InstalledPlugin> = {}) {
  const steps: StepRecord[] = [];
  const { host, store } = createHost();
  const result = await executeWorkflow({
    graph,
    triggerNodeId: "start",
    triggerPayload: { text: "hello" },
    secrets: {},
    installedPlugins,
    registry,
    host,
    limits: { ...defaultLimits, allowPrivateNetwork: true },
    onStep: (step) => {
      steps.push(step);
    },
  });
  return { result, steps, store };
}

function sendGraph(config: Record<string, JsonValue>): WorkflowGraph {
  return {
    nodes: [node("start", "manual_trigger"), node("send", "fixture.send", config)],
    edges: [edge("start", "send")],
  };
}

describe("plugins", () => {
  test("a plugin action runs with its plugin and resolved config", async () => {
    const { result } = await run(
      sendGraph({ plugin: "conn_1", text: "{{ trigger.text }} world", url: `${base}/send` }),
      { conn_1: installed },
    );
    expect(result.status).toBe("success");
    expect(result.output).toMatchObject({ auth: "Bearer fixture-token-12345" });
  });

  test("a node without a plugin or with a deleted one fails clearly", async () => {
    const missing = await run(sendGraph({ plugin: "", url: `${base}/send` }));
    expect(missing.result.error?.message).toBe("Choose a Fixture account plugin for send.");
    const deleted = await run(sendGraph({ plugin: "gone", url: `${base}/send` }), {
      conn_1: installed,
    });
    expect(deleted.result.error?.message).toContain("was deleted");
  });

  test("a call to a host outside the declared hosts is rejected", async () => {
    const { result } = await run(sendGraph({ plugin: "conn_1", url: "https://example.com/send" }), {
      conn_1: installed,
    });
    expect(result.status).toBe("error");
    expect(result.error?.message).toContain(
      "example.com was blocked because Fixture may only call 127.0.0.1",
    );
  });

  test("plugin values are redacted from recorded steps", async () => {
    const { result, steps } = await run(
      sendGraph({ plugin: "conn_1", text: "hi", url: `${base}/send` }),
      { conn_1: installed },
    );
    expect(result.status).toBe("success");
    const recorded = JSON.stringify(steps);
    expect(recorded).not.toContain("fixture-token-12345");
    expect(recorded).toContain("[secret]");
  });

  test("string values inside a JSON object plugin value are redacted one by one", async () => {
    const withHeaders: InstalledPlugin = {
      ...installed,
      values: { ...installed.values, headers: '{ "X-Gateway-Key": "gk_abc123", "X-N": "ab" }' },
    };
    const { result, steps } = await run(
      sendGraph({ plugin: "conn_1", text: "echo gk_abc123 ab", url: `${base}/send` }),
      { conn_1: withHeaders },
    );
    expect(result.status).toBe("success");
    const recorded = JSON.stringify(steps);
    expect(recorded).not.toContain("gk_abc123");
    expect(recorded).toContain("echo [secret] ab");
  });

  test("plugin storage keys are prefixed with the plugin id", async () => {
    const { result, store } = await run({
      nodes: [
        node("start", "manual_trigger"),
        node("remember", "fixture.remember", { key: "last", value: "{{ trigger.text }}" }),
      ],
      edges: [edge("start", "remember")],
    });
    expect(result.output).toBe("hello");
    expect([...store.keys()]).toEqual(["fixture:last"]);
  });

  test("an unknown node type fails validation with a readable message and fails the run", async () => {
    const graph: WorkflowGraph = {
      nodes: [node("start", "manual_trigger"), node("ghost", "missing.node")],
      edges: [edge("start", "ghost")],
    };
    expect(validateGraph(graph, registry)).toContainEqual({
      nodeId: "ghost",
      message:
        "ghost is a missing.node node, which is not available. Remove it or replace it with another node.",
    });
    const { result } = await run(graph);
    expect(result.status).toBe("error");
    expect(result.error).toEqual({
      nodeId: "ghost",
      message: "ghost is a missing.node node, which is not available in this app.",
    });
  });

  test("a plugin node without a plugin fails validation", () => {
    const issues = validateGraph(sendGraph({ plugin: "" }), registry);
    expect(issues).toContainEqual({
      nodeId: "send",
      message: "send: Choose a Fixture account plugin.",
    });
  });

  test("nodes are namespaced by plugin and core keeps its ids", () => {
    expect(registry.nodeOf("fixture.send")?.install?.label).toBe("Fixture account");
    expect(registry.nodeOf("http_request")?.plugin.id).toBe("core");
    expect(registry.defaultConfigOf("fixture.send")).toEqual({ plugin: "", text: "", url: "" });
  });
});

describe("plugin http limits", () => {
  const limits = { ...defaultLimits, allowPrivateNetwork: true };
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response("x".repeat(6 * 1024 * 1024)),
  });
  const url = `http://127.0.0.1:${server.port}/`;

  afterAll(() => {
    void server.stop(true);
  });

  test("a plugin cannot read a response over the size cap", async () => {
    const http = createPluginHttp({
      pluginName: "Test",
      hosts: ["127.0.0.1"],
      limits,
      overrides: { maxTimeoutMs: 600_000 },
    });
    await expect(http.request({ url })).rejects.toThrow("larger than 5 MB");
  });
});

describe("plugin hosts", () => {
  const server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request) => {
      const path = new URL(request.url).pathname;
      if (path === "/away") return Response.redirect("http://localhost:1/elsewhere", 302);
      if (path === "/here") return Response.redirect(`${new URL(request.url).origin}/end`, 302);
      if (path === "/port") return Response.redirect("http://127.0.0.1:1/end", 302);
      if (path === "/scheme") {
        return Response.redirect(`https://${new URL(request.url).host}/end`, 302);
      }
      return Response.json({ path, auth: request.headers.get("authorization") });
    },
  });
  const url = `http://127.0.0.1:${server.port}`;

  afterAll(() => {
    void server.stop(true);
  });

  test("a * entry allows any host and other rules stay exact", () => {
    expect(isHostAllowed("api.groq.com", ["*"])).toBe(true);
    expect(isHostAllowed("localhost", ["*"])).toBe(true);
    expect(isHostAllowed("api.groq.com", ["groq.com"])).toBe(false);
    expect(isHostAllowed("api.groq.com", ["*.groq.com"])).toBe(true);
  });

  test("a * plugin still cannot reach private addresses unless they are allowed", async () => {
    const blocked = createPluginHttp({ pluginName: "Open", hosts: ["*"], limits: defaultLimits });
    await expect(blocked.request({ url: `${url}/models` })).rejects.toThrow();
    const allowed = createPluginHttp({
      pluginName: "Open",
      hosts: ["*"],
      limits: { ...defaultLimits, allowPrivateNetwork: true },
    });
    const response = await allowed.request({ url: `${url}/models` });
    expect(response.body).toEqual({ path: "/models", auth: null });
  });

  test("a same-origin request refuses a redirect to another host", async () => {
    const http = createPluginHttp({
      pluginName: "Open",
      hosts: ["*"],
      limits: { ...defaultLimits, allowPrivateNetwork: true },
    });
    const headers = { Authorization: "Bearer secret" };
    await expect(http.request({ url: `${url}/away`, headers, sameOrigin: true })).rejects.toThrow(
      "was redirected to localhost:1, which Open does not follow",
    );
    const response = await http.request({ url: `${url}/here`, headers, sameOrigin: true });
    expect(response.body).toEqual({ path: "/end", auth: "Bearer secret" });
  });

  test("a same-origin request refuses a redirect to another port or scheme", async () => {
    const http = createPluginHttp({
      pluginName: "Open",
      hosts: ["*"],
      limits: { ...defaultLimits, allowPrivateNetwork: true },
    });
    const headers = { Authorization: "Bearer secret" };
    await expect(http.request({ url: `${url}/port`, headers, sameOrigin: true })).rejects.toThrow(
      "was redirected to 127.0.0.1:1, which Open does not follow",
    );
    await expect(http.request({ url: `${url}/scheme`, headers, sameOrigin: true })).rejects.toThrow(
      "which Open does not follow",
    );
  });
});

describe("files between nodes", () => {
  const graph: WorkflowGraph = {
    nodes: [
      node("start", "manual_trigger"),
      node("make", "fixture.make_file", { text: "héllo from a file" }),
      node("read", "fixture.read_file", { file: "{{ nodes.make.file }}" }),
    ],
    edges: [edge("start", "make"), edge("make", "read")],
  };

  async function runWith(files?: FileStore) {
    const steps: StepRecord[] = [];
    const result = await executeWorkflow({
      graph,
      triggerNodeId: "start",
      triggerPayload: null,
      secrets: {},
      registry,
      host: { ...createHost().host, files },
      limits: defaultLimits,
      onStep: (step) => {
        steps.push(step);
      },
    });
    return { result, made: steps.find((step) => step.nodeId === "make")?.output };
  }

  test("a file is carried inside the value when the host has no file store", async () => {
    const { result, made } = await runWith();
    expect(result).toMatchObject({ status: "success", output: "héllo from a file" });
    expect(made).toMatchObject({ file: { name: "note.txt", base64: expect.any(String) } });
  });

  test("a file is passed by reference when the host has a file store", async () => {
    const saved = new Map<string, Uint8Array>();
    const { result, made } = await runWith({
      async write({ name, mimeType, content }) {
        const bytes = content instanceof Uint8Array ? content : await readAll(content);
        saved.set("stored:1", bytes);
        return { id: "stored:1", name, mimeType, size: bytes.byteLength };
      },
      read: async (file) => new Response(new Uint8Array(saved.get(file.id)!)).body!,
    });
    expect(result).toMatchObject({ status: "success", output: "héllo from a file" });
    expect(made).toEqual({
      file: { id: "stored:1", name: "note.txt", mimeType: "text/plain", size: 18 },
    });
  });
});
