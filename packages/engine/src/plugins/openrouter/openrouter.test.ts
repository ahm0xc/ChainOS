import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { attachmentsOf } from "./input.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return { status: reply.status ?? 200, headers: {}, body: reply.body ?? {} };
      },
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: new Uint8Array([9, 9]),
      }),
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = key,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
    files: createPluginFiles({ limits: defaultLimits }),
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

const key = { apiKey: "sk-or-v1-abc" };

const answer = {
  id: "gen-1",
  model: "openai/gpt-5",
  choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Hello there" } }],
  usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13, cost: 0.0004 },
};

describe("openrouter plugin", () => {
  test("is registered with raised http limits", () => {
    const plugin = plugins.find((item) => item.id === "openrouter");
    expect(plugin?.hosts).toEqual(["openrouter.ai"]);
    expect(plugin?.http.maxTimeoutMs).toBe(600_000);
    expect(installOf("openrouter", "api_key")).not.toBeNull();
  });

  test("chat sends the key and returns text, usage and model", async () => {
    const { output, requests } = await runAction(
      "openrouter.chat",
      { model: " openai/gpt-5 ", prompt: "Hi", systemPrompt: "Be brief", temperature: "0.2" },
      [{ body: answer }],
      { ...key, siteUrl: "https://example.com", appName: "Chainos" },
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://openrouter.ai/api/v1/chat/completions",
        headers: {
          Authorization: "Bearer sk-or-v1-abc",
          "HTTP-Referer": "https://example.com",
          "X-Title": "Chainos",
        },
        json: {
          model: "openai/gpt-5",
          messages: [
            { role: "system", content: "Be brief" },
            { role: "user", content: "Hi" },
          ],
          temperature: 0.2,
        },
        timeoutMs: 120_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toMatchObject({
      text: "Hello there",
      json: null,
      model: "openai/gpt-5",
      finishReason: "stop",
      usage: { promptTokens: 10, completionTokens: 3, totalTokens: 13, cost: 0.0004 },
    });
  });

  test("chat sends fallbacks, attachments, reasoning and a schema", async () => {
    const file = fileValueOf({
      name: "scan.png",
      mimeType: "image/png",
      bytes: new Uint8Array([1, 2, 3]),
    });
    const { output, requests } = await runAction(
      "openrouter.chat",
      {
        model: "openai/gpt-5",
        fallbackModels: "anthropic/claude-sonnet-5-5\ngoogle/gemini-2.5-pro",
        prompt: "Describe",
        attachments: [file, "https://example.com/a.pdf"],
        reasoning: "low",
        maxTokens: "200",
        outputFormat: "json_schema",
        jsonSchema: '{"type":"object"}',
      },
      [
        {
          body: {
            ...answer,
            choices: [{ finish_reason: "stop", message: { content: '```json\n{"ok":true}\n```' } }],
          },
        },
      ],
    );
    const json = requests[0]?.json as Record<string, JsonValue>;
    expect(json.models).toEqual([
      "openai/gpt-5",
      "anthropic/claude-sonnet-5-5",
      "google/gemini-2.5-pro",
    ]);
    expect(json.model).toBeUndefined();
    expect(json.reasoning).toEqual({ effort: "low" });
    expect(json.max_tokens).toBe(200);
    expect(json.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: "answer", strict: true, schema: { type: "object" } },
    });
    expect(json.messages).toEqual([
      {
        role: "user",
        content: [
          { type: "text", text: "Describe" },
          { type: "image_url", image_url: { url: "data:image/png;base64,AQID" } },
          {
            type: "file",
            file: { filename: "document.pdf", file_data: "https://example.com/a.pdf" },
          },
        ],
      },
    ]);
    expect(output.json).toEqual({ ok: true });
  });

  test("chat rejects a model without a provider and bad numbers", async () => {
    await expect(runAction("openrouter.chat", { model: "gpt-5", prompt: "Hi" })).rejects.toThrow(
      "not an OpenRouter model",
    );
    await expect(
      runAction("openrouter.chat", { model: "openai/gpt-5", prompt: "Hi", temperature: "9" }),
    ).rejects.toThrow("Temperature must be a number from 0 to 2");
    await expect(
      runAction("openrouter.chat", { model: "openai/gpt-5", prompt: "" }),
    ).rejects.toThrow("Enter a prompt");
  });

  test("chat explains out of credits, rate limits and a bad key", async () => {
    const config = { model: "openai/gpt-5", prompt: "Hi" };
    await expect(
      runAction("openrouter.chat", config, [{ status: 402, body: { error: { message: "no" } } }]),
    ).rejects.toThrow("not enough credits");
    await expect(runAction("openrouter.chat", config, [{ status: 429 }])).rejects.toThrow(
      "rate limiting",
    );
    await expect(runAction("openrouter.chat", config, [{ status: 401 }])).rejects.toThrow(
      "did not accept the API key",
    );
    await expect(
      runAction("openrouter.chat", config, [
        { status: 400, body: { error: { message: "Bad model", metadata: { raw: "unknown" } } } },
      ]),
    ).rejects.toThrow("Bad model (unknown) (status 400)");
  });

  test("chat fails on errors hidden behind a 200 status", async () => {
    const config = { model: "openai/gpt-5", prompt: "Hi" };
    await expect(
      runAction("openrouter.chat", config, [{ body: { error: { message: "Provider down" } } }]),
    ).rejects.toThrow("Provider down");
    await expect(
      runAction("openrouter.chat", config, [
        { body: { choices: [{ finish_reason: "error", error: { message: "cut off" } }] } },
      ]),
    ).rejects.toThrow("failed while answering: cut off");
    await expect(
      runAction("openrouter.chat", config, [
        { body: { choices: [{ finish_reason: "length", message: { content: "" } }] } },
      ]),
    ).rejects.toThrow("ran out of tokens");
  });

  test("chat in JSON mode fails when the answer is not JSON", async () => {
    await expect(
      runAction(
        "openrouter.chat",
        { model: "openai/gpt-5", prompt: "Hi", outputFormat: "json_object" },
        [{ body: answer }],
      ),
    ).rejects.toThrow("did not answer with valid JSON");
  });

  test("attachments over the request limit are refused", async () => {
    const big = fileValueOf({
      name: "big.png",
      mimeType: "image/png",
      bytes: new Uint8Array(defaultLimits.maxHttpRequestBytes),
    });
    await expect(
      runAction("openrouter.chat", { model: "openai/gpt-5", prompt: "Hi", attachments: [big] }),
    ).rejects.toThrow("larger than 5 MB");
    await expect(
      runAction("openrouter.chat", {
        model: "openai/gpt-5",
        prompt: "Hi",
        attachments: [
          fileValueOf({ name: "a.zip", mimeType: "application/zip", bytes: new Uint8Array(1) }),
        ],
      }),
    ).rejects.toThrow("Only images and PDFs can be sent");
  });

  test("generate image returns file values", async () => {
    const { output, requests } = await runAction(
      "openrouter.generate_image",
      {
        model: "google/gemini-2.5-flash-image",
        prompt: "A red panda",
        aspectRatio: "16:9",
        count: "2",
        timeoutSeconds: "300",
      },
      [
        {
          body: {
            data: [{ b64_json: "AQID", media_type: "image/webp" }, { b64_json: "BAUG" }],
            usage: { cost: 0.08 },
          },
        },
      ],
    );
    expect(requests[0]).toMatchObject({
      url: "https://openrouter.ai/api/v1/images",
      timeoutMs: 300_000,
      json: {
        model: "google/gemini-2.5-flash-image",
        prompt: "A red panda",
        n: 2,
        aspect_ratio: "16:9",
      },
    });
    expect(output.count).toBe(2);
    expect(output.images).toEqual([
      { name: "image-1.webp", mimeType: "image/webp", size: 3, base64: "AQID" },
      { name: "image-2.png", mimeType: "image/png", size: 3, base64: "BAUG" },
    ]);
    expect(output.image).toEqual((output.images as JsonValue[])[0]!);
    await expect(
      runAction("openrouter.generate_image", { model: "a/b", prompt: "x" }, [
        { body: { data: [] } },
      ]),
    ).rejects.toThrow("did not return an image");
  });

  test("generate image rejects non-image references", async () => {
    const pdf = fileValueOf({
      name: "a.pdf",
      mimeType: "application/pdf",
      bytes: new Uint8Array(1),
    });
    await expect(
      runAction("openrouter.generate_image", { model: "a/b", prompt: "x", references: [pdf] }),
    ).rejects.toThrow("Only images can be sent");
  });

  test("create embedding accepts one text or a list", async () => {
    const reply = {
      body: {
        model: "openai/text-embedding-3-small",
        data: [{ embedding: [0.1, 0.2] }, { embedding: [0.3, 0.4] }],
        usage: { prompt_tokens: 4, total_tokens: 4 },
      },
    };
    const single = await runAction(
      "openrouter.create_embedding",
      { model: "openai/text-embedding-3-small", input: "hello" },
      [reply],
    );
    const sent = single.requests[0]?.json as Record<string, JsonValue>;
    expect(sent.input).toBe("hello");
    const many = await runAction(
      "openrouter.create_embedding",
      { model: "openai/text-embedding-3-small", input: ["a", "b"] },
      [reply],
    );
    expect(many.output).toMatchObject({
      count: 2,
      dimensions: 2,
      embedding: [0.1, 0.2],
      usage: { promptTokens: 4, totalTokens: 4 },
    });
    await expect(
      runAction("openrouter.create_embedding", { model: "a/b", input: ["a", 3] }),
    ).rejects.toThrow("non-empty text");
  });

  test("list models filters, trims and picks the endpoint", async () => {
    const models: JsonValue[] = [
      {
        id: "anthropic/claude-sonnet-5-5",
        name: "Claude Sonnet",
        context_length: 200000,
        architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] },
        pricing: { prompt: "0.000003", completion: "0.000015" },
        description: "long text",
      },
      { id: "openai/gpt-5", name: "GPT-5" },
    ];
    const { output, requests } = await runAction("openrouter.list_models", { search: "CLAUDE" }, [
      { body: { data: models } },
    ]);
    expect(requests[0]?.url).toBe("https://openrouter.ai/api/v1/models");
    expect(output).toEqual({
      count: 1,
      total: 1,
      models: [
        {
          id: "anthropic/claude-sonnet-5-5",
          name: "Claude Sonnet",
          contextLength: 200000,
          inputModalities: ["text", "image"],
          outputModalities: ["text"],
          pricing: { prompt: "0.000003", completion: "0.000015" },
        },
      ],
    });
    const image = await runAction("openrouter.list_models", { kind: "image", limit: "1" }, [
      { body: { data: models } },
    ]);
    expect(image.requests[0]?.query).toEqual({ output_modalities: "image" });
    expect(image.output).toMatchObject({ count: 1, total: 2 });
    const embeddings = await runAction("openrouter.list_models", { kind: "embeddings" }, [
      { body: { data: [] } },
    ]);
    expect(embeddings.requests[0]?.url).toBe("https://openrouter.ai/api/v1/embeddings/models");
  });

  test("get key info and the install test read the key", async () => {
    const reply = {
      body: {
        data: { label: "prod", usage: 1.5, limit: 10, limit_remaining: 8.5, is_free_tier: false },
      },
    };
    const { output } = await runAction("openrouter.get_key_info", {}, [reply]);
    expect(output).toEqual({
      label: "prod",
      usage: 1.5,
      limit: 10,
      limitRemaining: 8.5,
      isFreeTier: false,
    });
    const { http } = fakeHttp([reply, { status: 401 }]);
    const install = installOf("openrouter", "api_key");
    expect(await install?.test?.({ values: key, http, net: noNet })).toBe(
      "Connected to the key prod. $8.50 left on its limit.",
    );
    await expect(install?.test?.({ values: key, http, net: noNet })).rejects.toThrow(
      "did not accept",
    );
    await expect(install?.test?.({ values: {}, http, net: noNet })).rejects.toThrow("no API key");
  });

  test("stops reading attachments whose declared size is forged", async () => {
    const real = fileValueOf({
      name: "a.png",
      mimeType: "image/png",
      bytes: new Uint8Array(2 * 1024 * 1024),
    });
    let reads = 0;
    const files = createPluginFiles({ limits: defaultLimits });
    const counted = {
      ...files,
      bytes: (file: Parameters<typeof files.bytes>[0], maxBytes: number) => {
        reads++;
        return files.bytes(file, maxBytes);
      },
    };
    const forged = Array.from({ length: 40 }, () => ({ ...real, size: 1 }));
    await expect(attachmentsOf(forged, defaultLimits, counted)).rejects.toThrow("larger than 5 MB");
    expect(reads).toBe(2);
  });

  test("refuses an app name that cannot be sent in a header", async () => {
    await expect(
      runAction("openrouter.get_key_info", {}, [], { ...key, appName: "Чейнос" }),
    ).rejects.toThrow("The App name has characters");
  });

  test("a blank timeout uses the default", async () => {
    const { requests } = await runAction(
      "openrouter.chat",
      { model: "openai/gpt-5", prompt: "Hi", timeoutSeconds: "" },
      [{ body: answer }],
    );
    expect(requests[0]?.timeoutMs).toBe(120_000);
  });

  test("generate image returns the link of an image it cannot download", async () => {
    const definition = nodeOf("openrouter.generate_image")!;
    const { http } = fakeHttp([{ body: { data: [{ url: "https://cdn.example.com/1.png" }] } }]);
    const result = await definition.run!({
      config: definition.config.parse({ model: "a/b", prompt: "x" }),
      installed: key,
      http: {
        ...http,
        downloadFile: async () => {
          throw new Error("The request to cdn.example.com was blocked.");
        },
      },
      limits: defaultLimits,
      files: createPluginFiles({ limits: defaultLimits }),
    } as never);
    expect(result.output).toMatchObject({
      images: [],
      image: null,
      count: 0,
      links: ["https://cdn.example.com/1.png"],
    });
  });
});
