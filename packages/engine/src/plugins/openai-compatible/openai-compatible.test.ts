import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf, textOfBytes } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { endpointOf, headersOf, urlOf } from "./api.ts";

type Reply = Partial<HttpResponseOutput> & { bytes?: Uint8Array };

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const downloads: PluginHttpRequest[] = [];
  const queue = [...replies];
  return {
    requests,
    downloads,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return { status: reply.status ?? 200, headers: {}, body: reply.body ?? {} };
      },
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (input: PluginHttpRequest): Promise<HttpBytesResponse> => {
        if (!input.method) {
          downloads.push(input);
          if (input.url.includes("/fail")) throw new Error("The request failed with status 403.");
          return {
            status: 200,
            headers: { "content-type": "image/webp; charset=binary" },
            body: "",
            bytes: new Uint8Array([7]),
          };
        }
        requests.push(input);
        const reply = queue.shift() ?? {};
        return {
          status: reply.status ?? 200,
          headers: {},
          body: reply.body ?? "",
          bytes: reply.bytes ?? null,
        };
      },
    },
  };
}

const groq = { baseUrl: "https://api.groq.com/openai/v1/", apiKey: "gsk_secret" };

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = groq,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests, downloads } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
    files: createPluginFiles({ limits: defaultLimits }),
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests, downloads };
}

const answer = {
  id: "chatcmpl-1",
  model: "llama-3.3-70b-versatile",
  choices: [
    {
      finish_reason: "stop",
      message: { role: "assistant", content: "Hello there", reasoning_content: "Say hi." },
    },
  ],
};

describe("openai compatible plugin", () => {
  test("is registered with any host and raised http limits", () => {
    const plugin = plugins.find((item) => item.id === "openai-compatible");
    expect(plugin?.hosts).toEqual(["*"]);
    expect(plugin?.http.maxTimeoutMs).toBe(600_000);
    const install = installOf("openai-compatible", "api_key");
    expect(install?.fields.map((field) => [field.name, field.optional ?? false])).toEqual([
      ["baseUrl", false],
      ["apiKey", true],
      ["headers", true],
    ]);
  });

  test("paths are joined under the base URL", () => {
    const endpoint = endpointOf(groq);
    expect(urlOf(endpoint, "/models")).toBe("https://api.groq.com/openai/v1/models");
    expect(urlOf(endpoint, "chat/completions")).toBe(
      "https://api.groq.com/openai/v1/chat/completions",
    );
    expect(urlOf(endpointOf({ baseUrl: "http://localhost:11434" }), "/v1/models")).toBe(
      "http://localhost:11434/v1/models",
    );
    expect(urlOf(endpointOf({ baseUrl: "https://gw.example.com/v1?api-version=2" }), "/x")).toBe(
      "https://gw.example.com/v1/x?api-version=2",
    );
  });

  test("paths that leave the base URL are refused", () => {
    const endpoint = endpointOf(groq);
    for (const path of [
      "https://evil.example.com/models",
      "//evil.example.com/models",
      "/../../models",
      "/a/%2e%2e/%2E%2E/models",
      "/a\\..\\b",
      "javascript:alert(1)",
      "/a/..%2f..%2fadmin",
      "/a/%2F%2Fevil",
      "/a/%5c..%5Cadmin",
    ]) {
      expect(() => urlOf(endpoint, path)).toThrow();
    }
    expect(() => urlOf(endpoint, "/models?x=1")).toThrow("Put query parameters in Query");
  });

  test("base URLs must be http or https without credentials", () => {
    expect(() => endpointOf({ baseUrl: "" })).toThrow("no base URL");
    expect(() => endpointOf({ baseUrl: "ftp://example.com" })).toThrow("must start with https://");
    expect(() => endpointOf({ baseUrl: "api.openai.com/v1" })).toThrow("not a valid base URL");
    expect(() => endpointOf({ baseUrl: "https://me:pw@example.com" })).toThrow("API key field");
  });

  test("the key and extra headers are sent only when set", () => {
    expect(headersOf({ baseUrl: "http://localhost:1234/v1" })).toEqual({});
    expect(
      headersOf({ ...groq, apiKey: "Bearer abc", headers: '{ "X-Team": "sales", "X-N": 3 }' }),
    ).toEqual({ Authorization: "Bearer abc", "X-Team": "sales", "X-N": "3" });
    expect(() => headersOf({ ...groq, headers: "X-Team: sales" })).toThrow("not valid JSON");
    expect(() => headersOf({ ...groq, headers: '{ "bad name": "x" }' })).toThrow(
      "not a valid header name",
    );
  });

  test("an extra Authorization header of any case replaces the Bearer key", () => {
    expect(headersOf({ ...groq, headers: '{ "authorization": "Basic zzz" }' })).toEqual({
      authorization: "Basic zzz",
    });
    expect(headersOf({ ...groq, headers: '{ "AUTHORIZATION": "Token t" }' })).toEqual({
      AUTHORIZATION: "Token t",
    });
  });

  test("extra headers the plugin sets itself are refused in any case", () => {
    for (const name of [
      "Content-Type",
      "content-type",
      "CONTENT-LENGTH",
      "Transfer-Encoding",
      "host",
      "Connection",
    ]) {
      expect(() => headersOf({ ...groq, headers: JSON.stringify({ [name]: "x" }) })).toThrow(
        `${name} cannot be an extra header`,
      );
    }
  });

  test("extra header values with line breaks or null characters are refused without the value", () => {
    for (const value of ["gk_abc\r\nX-Evil: 1", "gk_abc\nmore", "gk_abc\u0000"]) {
      let message = "";
      try {
        headersOf({ ...groq, headers: JSON.stringify({ "X-Key": value }) });
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toBe("The header X-Key has a line break or null character in its value.");
    }
  });

  test("the action's own content type wins over the extra headers", async () => {
    const audio = fileValueOf({
      name: "a.mp3",
      mimeType: "audio/mpeg",
      bytes: new Uint8Array([1]),
    });
    const { requests } = await runAction(
      "openai-compatible.transcribe_audio",
      { model: "whisper-1", audio },
      [{ body: { text: "Hi" } }],
      { ...groq, headers: '{ "authorization": "Basic zzz", "X-Team": "sales" }' },
    );
    const headers = requests[0]!.headers!;
    expect(Object.keys(headers).sort()).toEqual(["Content-Type", "X-Team", "authorization"]);
    expect(headers.authorization).toBe("Basic zzz");
    expect(headers["Content-Type"]).toStartWith("multipart/form-data; boundary=");
  });

  test("chat sends a standard body and reads reasoning_content without usage", async () => {
    const { output, requests } = await runAction(
      "openai-compatible.chat",
      {
        model: " llama-3.3-70b-versatile ",
        prompt: "Hi",
        systemPrompt: "Be brief",
        temperature: "0.2",
        maxTokens: "200",
        reasoning: "low",
        outputFormat: "json_schema",
        jsonSchema: '{ "type": "object" }',
        attachments: "https://example.com/cat.png",
      },
      [{ body: { ...answer, choices: [{ ...answer.choices[0], message: { content: "{}" } }] } }],
      { ...groq, headers: '{ "X-Team": "sales" }' },
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://api.groq.com/openai/v1/chat/completions",
        headers: { Authorization: "Bearer gsk_secret", "X-Team": "sales" },
        json: {
          model: "llama-3.3-70b-versatile",
          messages: [
            { role: "system", content: "Be brief" },
            {
              role: "user",
              content: [
                { type: "text", text: "Hi" },
                { type: "image_url", image_url: { url: "https://example.com/cat.png" } },
              ],
            },
          ],
          temperature: 0.2,
          max_tokens: 200,
          reasoning_effort: "low",
          response_format: {
            type: "json_schema",
            json_schema: { name: "answer", strict: true, schema: { type: "object" } },
          },
        },
        timeoutMs: 120_000,
        failOnErrorStatus: false,
        sameOrigin: true,
      },
    ]);
    expect(output.json).toEqual({});
    expect(output.usage).toEqual({ promptTokens: null, completionTokens: null, totalTokens: null });

    const plain = await runAction(
      "openai-compatible.chat",
      { model: "llama3.2", prompt: "Hi" },
      [{ body: { ...answer, usage: { prompt_tokens: 4, completion_tokens: 2, total_tokens: 6 } } }],
      { baseUrl: "http://localhost:11434/v1" },
    );
    expect(plain.requests[0]?.headers).toEqual({});
    expect(plain.requests[0]?.url).toBe("http://localhost:11434/v1/chat/completions");
    expect(plain.output).toEqual({
      text: "Hello there",
      json: null,
      model: "llama-3.3-70b-versatile",
      finishReason: "stop",
      id: "chatcmpl-1",
      reasoning: "Say hi.",
      usage: { promptTokens: 4, completionTokens: 2, totalTokens: 6 },
    });
  });

  test("chat refuses PDFs and models with spaces", async () => {
    await expect(
      runAction("openai-compatible.chat", {
        model: "gpt-5-mini",
        prompt: "Read",
        attachments: [
          fileValueOf({ name: "a.pdf", mimeType: "application/pdf", bytes: new Uint8Array([1]) }),
        ],
      }),
    ).rejects.toThrow("Only images can be sent");
    await expect(
      runAction("openai-compatible.chat", { model: "gpt 5", prompt: "Hi" }),
    ).rejects.toThrow("cannot contain spaces");
  });

  test("errors are explained from each body shape", async () => {
    const cases: [Reply, string][] = [
      [
        { status: 400, body: { error: { message: "model not found" } } },
        "api.groq.com rejected the request: model not found (status 400).",
      ],
      [{ status: 500, body: { error: "upstream crashed" } }, "upstream crashed (status 500)"],
      [{ status: 400, body: { object: "error", message: "bad temp" } }, "bad temp (status 400)"],
      [{ status: 422, body: { detail: [{ msg: "field required" }] } }, "field required"],
      [{ status: 502, body: "Bad gateway from proxy" }, "Bad gateway from proxy (status 502)"],
      [{ status: 502, body: "<html>oops</html>" }, "rejected the request with status 502."],
      [{ status: 401, body: {} }, "api.groq.com did not accept the API key."],
      [{ status: 404, body: "" }, "has no such endpoint"],
      [{ status: 429, body: {} }, "is rate limiting these requests"],
      [
        { status: 200, body: { error: { message: "hidden failure" } } },
        "reported an error: hidden failure",
      ],
    ];
    for (const [reply, message] of cases) {
      await expect(
        runAction("openai-compatible.chat", { model: "m", prompt: "Hi" }, [reply]),
      ).rejects.toThrow(message);
    }
  });

  test("generate image saves base64 and downloads links without the key", async () => {
    const { output, requests, downloads } = await runAction(
      "openai-compatible.generate_image",
      { model: "gpt-image-1", prompt: "A cat", size: "1024x1024", quality: "high", count: "2" },
      [
        {
          body: {
            output_format: "webp",
            data: [
              { b64_json: Buffer.from("img").toString("base64") },
              { url: "https://cdn.example.com/2.webp" },
            ],
          },
        },
      ],
      { ...groq, headers: '{ "X-Gateway": "secret" }' },
    );
    expect(requests[0]?.url).toBe("https://api.groq.com/openai/v1/images/generations");
    expect(requests[0]?.json).toEqual({
      model: "gpt-image-1",
      prompt: "A cat",
      n: 2,
      size: "1024x1024",
      quality: "high",
    });
    expect(requests[0]?.sameOrigin).toBe(true);
    expect(downloads).toEqual([{ url: "https://cdn.example.com/2.webp", timeoutMs: 120_000 }]);
    expect((output.images as JsonValue[])[1]).toMatchObject({
      name: "image-2.webp",
      mimeType: "image/webp",
    });
    expect(output.count).toBe(2);
    expect(output.model).toBe("gpt-image-1");
    expect(output.image).toMatchObject({ name: "image-1.webp", mimeType: "image/webp" });
  });

  test("generate image keeps only the requested number of images", async () => {
    const data = Array.from({ length: 20 }, (_, index) => ({
      url: `https://cdn.example.com/${index}.png`,
    }));
    const single = await runAction(
      "openai-compatible.generate_image",
      { model: "m", prompt: "x" },
      [{ body: { data } }],
    );
    expect(single.downloads).toHaveLength(1);
    expect(single.output.count).toBe(1);
    const pair = await runAction(
      "openai-compatible.generate_image",
      { model: "m", prompt: "x", count: "2" },
      [{ body: { data } }],
    );
    expect(pair.downloads.map((item) => item.url)).toEqual([
      "https://cdn.example.com/0.png",
      "https://cdn.example.com/1.png",
    ]);
    await expect(
      runAction("openai-compatible.generate_image", { model: "m", prompt: "x", count: "11" }),
    ).rejects.toThrow();
  });

  test("generate image names data URL images by their own type", async () => {
    const jpeg = `data:image/jpeg;base64,${Buffer.from("jpg").toString("base64")}`;
    const { output } = await runAction(
      "openai-compatible.generate_image",
      { model: "m", prompt: "x" },
      [{ body: { output_format: "png", data: [{ url: jpeg }] } }],
    );
    expect(output.image).toMatchObject({ name: "image-1.jpg", mimeType: "image/jpeg", size: 3 });
    await expect(
      runAction("openai-compatible.generate_image", { model: "m", prompt: "x" }, [
        { body: { data: [{ url: "data:image/svg+xml,<svg/>" }] } },
      ]),
    ).rejects.toThrow("data URL that is not base64");
  });

  test("generate image reports the status when every download fails", async () => {
    await expect(
      runAction("openai-compatible.generate_image", { model: "m", prompt: "x", count: "2" }, [
        {
          body: {
            data: [
              { url: "https://cdn.example.com/fail/1.png" },
              { url: "https://cdn.example.com/fail/2.png" },
            ],
          },
        },
      ]),
    ).rejects.toThrow("none could be downloaded. The request failed with status 403.");
  });

  test("generate image fails when no image comes back", async () => {
    await expect(
      runAction("openai-compatible.generate_image", { model: "m", prompt: "x" }, [
        { body: { data: [] } },
      ]),
    ).rejects.toThrow("did not return an image");
  });

  test("create embedding sends dimensions and returns vectors", async () => {
    const { output, requests } = await runAction(
      "openai-compatible.create_embedding",
      { model: "text-embedding-3-small", input: ["a", "b"], dimensions: "2" },
      [
        {
          body: {
            model: "text-embedding-3-small",
            data: [{ embedding: [0.1, 0.2] }, { embedding: [0.3, 0.4] }],
            usage: { prompt_tokens: 2, total_tokens: 2 },
          },
        },
      ],
    );
    expect(requests[0]?.json).toEqual({
      model: "text-embedding-3-small",
      input: ["a", "b"],
      dimensions: 2,
    });
    expect(requests[0]?.sameOrigin).toBe(true);
    expect(output).toEqual({
      embeddings: [
        [0.1, 0.2],
        [0.3, 0.4],
      ],
      embedding: [0.1, 0.2],
      count: 2,
      dimensions: 2,
      model: "text-embedding-3-small",
      usage: { promptTokens: 2, completionTokens: null, totalTokens: 2 },
    });
  });

  test("transcribe audio uploads multipart and fills missing details with null", async () => {
    const audio = fileValueOf({
      name: "call.mp3",
      mimeType: "audio/mpeg",
      bytes: new TextEncoder().encode("AUDIO"),
    });
    const { output, requests } = await runAction(
      "openai-compatible.transcribe_audio",
      { model: "whisper-1", audio, language: "en", prompt: "Northwind" },
      [{ body: { text: "Hello" } }],
    );
    const request = requests[0]!;
    expect(request.url).toBe("https://api.groq.com/openai/v1/audio/transcriptions");
    expect(request.headers?.Authorization).toBe("Bearer gsk_secret");
    expect(request.sameOrigin).toBe(true);
    expect(request.headers?.["Content-Type"]).toStartWith("multipart/form-data; boundary=");
    const body = textOfBytes(request.bodyBytes!);
    expect(body).toContain('name="model"\r\n\r\nwhisper-1\r\n');
    expect(body).toContain('name="response_format"\r\n\r\njson\r\n');
    expect(body).toContain('name="language"\r\n\r\nen\r\n');
    expect(body).toContain('name="prompt"\r\n\r\nNorthwind\r\n');
    expect(body).toContain(
      'name="file"; filename="call.mp3"\r\nContent-Type: audio/mpeg\r\n\r\nAUDIO\r\n',
    );
    expect(output).toEqual({ text: "Hello", language: null, duration: null });

    const verbose = await runAction(
      "openai-compatible.transcribe_audio",
      { model: "whisper-1", audio, responseFormat: "verbose_json" },
      [{ body: { text: "Hi", language: "english", duration: 1.5 } }],
    );
    expect(verbose.output).toEqual({ text: "Hi", language: "english", duration: 1.5 });
  });

  test("transcribe audio adds an extension from the type when the name has none", async () => {
    const cases: [string, string, string][] = [
      ["recording", "audio/mp4", "recording.m4a"],
      ["voice", "audio/mpeg", "voice.mp3"],
      ["memo", "audio/wav", "memo.wav"],
      ["clip", "audio/webm;codecs=opus", "clip.webm"],
      ["note", "audio/ogg", "note.ogg"],
      ["take", "audio/flac", "take.flac"],
      ["old", "audio/mpga", "old.mpga"],
      ["call.mp3", "audio/wav", "call.mp3"],
      ["blob", "application/octet-stream", "blob"],
    ];
    for (const [name, mimeType, expected] of cases) {
      const audio = fileValueOf({ name, mimeType, bytes: new Uint8Array([1]) });
      const { requests } = await runAction(
        "openai-compatible.transcribe_audio",
        { model: "whisper-1", audio },
        [{ body: { text: "Hi" } }],
      );
      expect(textOfBytes(requests[0]!.bodyBytes!)).toContain(`filename="${expected}"`);
    }
  });

  test("transcribe audio refuses non-files and files over the request limit", async () => {
    await expect(
      runAction("openai-compatible.transcribe_audio", {
        model: "whisper-1",
        audio: "https://x/a.mp3",
      }),
    ).rejects.toThrow("Pass the audio as a file");
    const huge = {
      id: "stored:1",
      name: "long.wav",
      mimeType: "audio/wav",
      size: defaultLimits.maxHttpRequestBytes,
    };
    await expect(
      runAction("openai-compatible.transcribe_audio", { model: "whisper-1", audio: huge }),
    ).rejects.toThrow("long.wav is larger than");
  });

  test("generate speech returns the audio bytes as a file", async () => {
    const { output, requests } = await runAction(
      "openai-compatible.generate_speech",
      { model: "gpt-4o-mini-tts", input: "Hello", voice: "alloy", format: "wav", speed: "1.5" },
      [{ bytes: new Uint8Array([1, 2, 3]) }],
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: "https://api.groq.com/openai/v1/audio/speech",
      headers: { Authorization: "Bearer gsk_secret" },
      json: {
        model: "gpt-4o-mini-tts",
        input: "Hello",
        voice: "alloy",
        response_format: "wav",
        speed: 1.5,
      },
      sameOrigin: true,
    });
    expect(output.model).toBe("gpt-4o-mini-tts");
    expect(output.audio).toMatchObject({ name: "speech.wav", mimeType: "audio/wav", size: 3 });

    await expect(
      runAction(
        "openai-compatible.generate_speech",
        { model: "tts-1", input: "Hi", voice: "nobody" },
        [{ status: 400, body: { error: { message: "unknown voice" } } }],
      ),
    ).rejects.toThrow("unknown voice");
  });

  test("list models filters by id and applies the limit", async () => {
    const { output, requests } = await runAction(
      "openai-compatible.list_models",
      { search: "LLAMA", limit: "1" },
      [
        {
          body: {
            data: [
              { id: "llama-3.3-70b-versatile", owned_by: "Meta", created: 1733447754 },
              { id: "whisper-large-v3", owned_by: "OpenAI" },
              { id: "llama-3.1-8b-instant" },
            ],
          },
        },
      ],
    );
    expect(requests[0]).toMatchObject({
      url: "https://api.groq.com/openai/v1/models",
      timeoutMs: 60_000,
      sameOrigin: true,
    });
    const slow = await runAction("openai-compatible.list_models", { timeoutSeconds: "300" }, [
      { body: { data: [] } },
    ]);
    expect(slow.requests[0]?.timeoutMs).toBe(300_000);
    expect(output).toEqual({
      count: 1,
      total: 2,
      models: [{ id: "llama-3.3-70b-versatile", ownedBy: "Meta", created: 1733447754 }],
    });
  });

  test("custom request sends the path, query and body and returns the response", async () => {
    const { output, requests } = await runAction(
      "openai-compatible.custom_request",
      {
        method: "POST",
        path: "/responses",
        query: [{ key: "trace", value: "1" }],
        body: '{ "model": "gpt-5-mini", "input": "Hi" }',
      },
      [{ status: 201, body: { id: "resp_1" } }],
    );
    expect(requests[0]).toEqual({
      method: "POST",
      url: "https://api.groq.com/openai/v1/responses",
      query: { trace: "1" },
      headers: { Authorization: "Bearer gsk_secret" },
      json: { model: "gpt-5-mini", input: "Hi" },
      timeoutMs: 120_000,
      failOnErrorStatus: false,
      sameOrigin: true,
    });
    expect(output).toEqual({ status: 201, body: { id: "resp_1" } });

    const text = await runAction(
      "openai-compatible.custom_request",
      { method: "GET", path: "files", body: "{ ignored" },
      [{ body: "plain text" }],
    );
    expect(text.requests[0]?.json).toBeUndefined();
    expect(text.output).toEqual({ status: 200, body: "plain text" });
  });

  test("custom request refuses escaping paths and fails on error statuses", async () => {
    for (const path of [
      "https://evil.example.com/x",
      "//evil.example.com/x",
      "/../admin",
      "/..%2Fadmin",
      "/..%5cadmin",
    ]) {
      const run = runAction("openai-compatible.custom_request", { method: "GET", path });
      await expect(run).rejects.toThrow();
    }
    await expect(
      runAction("openai-compatible.custom_request", { method: "DELETE", path: "/files/1" }, [
        { status: 404, body: { error: { message: "No such file" } } },
      ]),
    ).rejects.toThrow("No such file (status 404)");
  });

  test("the install test counts the models", async () => {
    const install = installOf("openai-compatible", "api_key");
    const { http, requests } = fakeHttp([{ body: { data: [{ id: "a" }, { id: "b" }] } }]);
    expect(await install?.test?.({ values: groq, http, net: noNet })).toBe(
      "Connected to api.groq.com. 2 models available.",
    );
    expect(requests[0]?.url).toBe("https://api.groq.com/openai/v1/models");
    expect(requests[0]?.sameOrigin).toBe(true);
    const local = fakeHttp([{ body: { data: [{ id: "llama3.2" }] } }]);
    expect(
      await install?.test?.({
        values: { baseUrl: "http://localhost:11434/v1" },
        http: local.http,
        net: noNet,
      }),
    ).toBe("Connected to localhost:11434. 1 model available.");
    expect(local.requests[0]?.headers).toEqual({});
  });

  test("max tokens uses the name the server and model accept", async () => {
    const sentFor = async (model: string, baseUrl: string) => {
      const { requests } = await runAction(
        "openai-compatible.chat",
        { model, prompt: "Hi", maxTokens: "10" },
        [{ body: answer }],
        { baseUrl },
      );
      return Object.keys(requests[0]?.json as Record<string, JsonValue>).filter((key) =>
        key.startsWith("max_"),
      );
    };
    const openai = "https://api.openai.com/v1";
    const local = "http://localhost:11434/v1";
    expect(await sentFor("gpt-4o", openai)).toEqual(["max_completion_tokens"]);
    expect(await sentFor("m", "https://x.openai.azure.com/openai/v1")).toEqual([
      "max_completion_tokens",
    ]);
    for (const model of ["gpt-5-mini", "openai/o3", "openai.gpt-5"]) {
      expect(await sentFor(model, local)).toEqual(["max_completion_tokens"]);
    }
    for (const model of ["gpt-4o", "gpt-oss:20b", "llama3.2"]) {
      expect(await sentFor(model, local)).toEqual(["max_tokens"]);
    }
  });

  test("a base url with a key in its query string is refused", () => {
    expect(() => endpointOf({ baseUrl: "https://gw.example.com/v1?key=sk-secret" })).toThrow(
      "Put a key in the API key field",
    );
    expect(() =>
      endpointOf({ baseUrl: "https://gw.example.com/v1?api-version=2&token=t" }),
    ).toThrow("query string");
  });

  test("attachments are measured by what is read, not by their declared size", async () => {
    const real = fileValueOf({
      name: "a.png",
      mimeType: "image/png",
      bytes: new Uint8Array(2 * 1024 * 1024),
    });
    const forged = { ...real, size: 1 };
    await expect(
      runAction("openai-compatible.chat", {
        model: "m",
        prompt: "Hi",
        attachments: Array.from({ length: 40 }, () => forged),
      }),
    ).rejects.toThrow("larger than 5 MB");
    await expect(
      runAction("openai-compatible.chat", {
        model: "m",
        prompt: "Hi",
        attachments: Array.from({ length: 51 }, () => "https://example.com/a.png"),
      }),
    ).rejects.toThrow("at most 50 attachments");
  });

  test("blank timeouts fall back to the defaults", async () => {
    const chat = await runAction(
      "openai-compatible.chat",
      { model: "m", prompt: "Hi", timeoutSeconds: "" },
      [{ body: answer }],
    );
    expect(chat.requests[0]?.timeoutMs).toBe(120_000);
    const list = await runAction("openai-compatible.list_models", { timeoutSeconds: " " }, [
      { body: { data: [] } },
    ]);
    expect(list.requests[0]?.timeoutMs).toBe(60_000);
  });
});
