import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import type { HttpFileResponse, PluginHttpRequest } from "../contract.ts";
import { nodeOf } from "../registry.ts";
import { signatureOf } from "./webhook.ts";
import { websetItemOf, websetOf, websetSearchOf } from "./websets.ts";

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
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
      downloadFile: async (): Promise<HttpFileResponse> => ({
        status: 200,
        headers: {},
        body: "",
        file: null,
      }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const key = { apiKey: "exa-test-123" };
const auth = { "x-api-key": "exa-test-123" };
const webhookUrl = "https://chainos.example/api/hooks/tok_1234567890abcdef";
const secret = "whsec_test_secret";
const monitorState = { monitorId: "mon_1", secret };
const websetState = { webhookId: "wh_1", secret };
const hookTag = createHash("sha256").update(webhookUrl).digest("hex").slice(0, 16);
const monitorListUrl = `https://api.exa.ai/monitors?type=all&limit=100&metadata%5BchainosHook%5D=${hookTag}`;
const webhookListUrl = "https://api.exa.ai/websets/v0/webhooks?limit=200";
const noLeftovers = { body: { data: [], hasMore: false, nextCursor: null } };
const monitorMetadata = { createdBy: "chainos", chainosHook: hookTag };

function webhookOf(name: string) {
  const definition = nodeOf(`exa.${name}`);
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error(`exa.${name} is not registered.`);
  return { definition, webhook };
}

async function turnOn(name: string, config: Record<string, JsonValue>, replies: Reply[]) {
  const { definition, webhook } = webhookOf(name);
  const fake = fakeHttp(replies);
  const context = {
    http: fake.http,
    installed: key,
    config: definition.config.parse(config),
    webhookUrl,
  };
  const enabling = webhook.enable?.(context as never);
  return { context, enabling, requests: fake.requests, webhook };
}

async function signed(body: JsonValue, options: { key?: string; at?: number } = {}) {
  const text = JSON.stringify(body);
  const timestamp = String(Math.floor((options.at ?? Date.now()) / 1000));
  const signature = await signatureOf(options.key ?? secret, timestamp, text);
  return { text, header: `t=${timestamp},v1=${signature}` };
}

async function deliver(
  name: string,
  body: JsonValue,
  input: {
    config?: Record<string, JsonValue>;
    state?: JsonValue;
    key?: string;
    at?: number;
    text?: string;
    headers?: Record<string, string>;
  } = {},
) {
  const { definition, webhook } = webhookOf(name);
  const { text, header } = await signed(body, input);
  return webhook.parse({
    request: {
      method: "POST",
      headers: { "exa-signature": header, ...input.headers },
      query: {},
      body,
      text: input.text ?? text,
    },
    config: definition.config.parse(input.config ?? {}),
    installed: key,
    state: input.state === undefined ? monitorState : input.state,
  });
}

const skipped = { response: { status: 200, headers: {}, body: { skipped: true } } };

function searchRun(data: Record<string, JsonValue> = {}, type = "monitor.run.completed") {
  return {
    id: "event_1",
    object: "event",
    type,
    createdAt: "2026-12-23T09:00:05.000Z",
    data: {
      id: "run_1",
      monitorId: "mon_1",
      type: "search",
      status: "completed",
      output: {
        results: [
          {
            title: "Guide",
            url: "https://example.com/guide",
            id: "https://example.com/guide",
            highlights: ["A passage.", 3],
            score: 0.9,
          },
        ],
        content: "One new guide.",
        grounding: [
          {
            field: "content",
            citations: [{ url: "https://example.com/guide" }],
            confidence: "high",
          },
        ],
      },
      startedAt: "2026-12-23T09:00:00.000Z",
      completedAt: "2026-12-23T09:00:04.000Z",
      metadata: { createdBy: "chainos" },
      ...data,
    },
  };
}

function urlRun(results: JsonValue[], data: Record<string, JsonValue> = {}) {
  return {
    id: "event_2",
    object: "event",
    type: "monitor.run.completed",
    createdAt: "2026-12-23T09:00:05.000Z",
    data: {
      id: "run_2",
      monitorId: "mon_1",
      type: "url",
      status: "completed",
      output: { results, hasMore: false, nextCursor: null },
      completedAt: "2026-12-23T09:00:04.000Z",
      ...data,
    },
  };
}

const unchangedPage = {
  url: "https://example.com/about",
  statusCode: 200,
  fetchedAt: "2026-12-23T09:00:01.000Z",
  previousFetchedAt: "2026-12-22T09:00:01.000Z",
  hasChange: false,
};

const changedPage = {
  url: "https://example.com/pricing",
  statusCode: 200,
  fetchedAt: "2026-12-23T09:00:02.000Z",
  previousFetchedAt: "2026-12-22T09:00:02.000Z",
  hasChange: true,
  content: "Pro went to $25.",
  diff: "- $20\n+ $25",
};

function websetEvent(type: string, data: Record<string, JsonValue>) {
  return { id: "event_3", object: "event", type, data, createdAt: "2026-12-23T09:00:05.000Z" };
}

const item = {
  id: "witem_1",
  object: "webset_item",
  source: "search",
  websetId: "webset_1",
  properties: {
    type: "company",
    url: "https://example.com/",
    description: "Builds tools.",
    company: { name: "Example Inc" },
  },
  evaluations: [
    { criterion: "Is software", reasoning: "It says so.", satisfied: "yes", references: [] },
  ],
  enrichments: [
    { object: "enrichment_result", status: "completed", result: ["Ada"], enrichmentId: "we_1" },
  ],
  createdAt: "2026-12-23T09:00:00.000Z",
};

describe("exa search monitor trigger", () => {
  test("turning it on creates a search monitor and turning it off deletes it", async () => {
    const { context, enabling, requests, webhook } = await turnOn(
      "search_monitor",
      {
        query: "new workflow tools",
        period: "6h",
        numResults: "20",
        includeDomains: "github.com, news.ycombinator.com",
        contents: "summary",
        summaryQuery: "What is new?",
        answerFrom: "data",
        outputSchema: '{ "properties": { "tools": { "type": "string" } } }',
      },
      [
        noLeftovers,
        { status: 201, body: { id: "mon_1", type: "search", webhookSecret: secret } },
        { status: 404 },
      ],
    );
    const state = await enabling;
    expect(state).toEqual({ monitorId: "mon_1", secret });
    expect(requests[0]).toMatchObject({ url: monitorListUrl, headers: auth, timeoutMs: 10_000 });
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: "https://api.exa.ai/monitors",
      headers: auth,
      timeoutMs: 10_000,
    });
    expect(requests[1]?.json).toEqual({
      type: "search",
      name: "ChainOS: new workflow tools",
      search: {
        query: "new workflow tools",
        numResults: 20,
        includeDomains: ["github.com", "news.ycombinator.com"],
        contents: { summary: { query: "What is new?" } },
      },
      trigger: { type: "interval", period: "6h" },
      outputSchema: { type: "object", properties: { tools: { type: "string" } } },
      webhook: { url: webhookUrl, events: ["monitor.run.completed"] },
      metadata: monitorMetadata,
    });
    await webhook.disable?.({ ...context, state: state ?? null } as never);
    expect(requests[2]).toMatchObject({
      method: "DELETE",
      url: "https://api.exa.ai/monitors/mon_1",
    });
  });

  test("the default settings read highlights once a day and write a short text", async () => {
    const { enabling, requests } = await turnOn("search_monitor", { query: "news" }, [
      noLeftovers,
      { status: 201, body: { id: "mon_1", webhookSecret: secret } },
    ]);
    await enabling;
    expect(requests[1]?.json).toMatchObject({
      name: "ChainOS: news",
      search: { query: "news", numResults: 10, contents: { highlights: true } },
      trigger: { type: "interval", period: "1d" },
      outputSchema: { type: "text" },
    });
    const answerFrom = nodeOf("exa.search_monitor")!.fields.find(
      (field) => field.name === "answerFrom",
    );
    expect(answerFrom && "options" in answerFrom ? answerFrom.options : []).toEqual([
      { value: "text", label: "A short text" },
      { value: "data", label: "Data that fits a schema" },
    ]);
  });

  test("the full text is capped at 5000 characters unless told otherwise", async () => {
    const capped = await turnOn("search_monitor", { query: "news", contents: "text" }, [
      noLeftovers,
      { status: 201, body: { id: "mon_1", webhookSecret: secret } },
    ]);
    await capped.enabling;
    expect(capped.requests[1]?.json).toMatchObject({
      search: { contents: { text: { maxCharacters: 5000 } } },
    });
    const custom = await turnOn(
      "search_monitor",
      { query: "news", contents: "text", maxCharacters: "2000" },
      [noLeftovers, { status: 201, body: { id: "mon_1", webhookSecret: secret } }],
    );
    await custom.enabling;
    expect(custom.requests[1]?.json).toMatchObject({
      search: { contents: { text: { maxCharacters: 2000 } } },
    });
    const blank = await turnOn(
      "search_monitor",
      { query: "news", contents: "text", maxCharacters: "" },
      [noLeftovers, { status: 201, body: { id: "mon_1", webhookSecret: secret } }],
    );
    await blank.enabling;
    expect(blank.requests[1]?.json).toMatchObject({
      search: { contents: { text: { maxCharacters: 5000 } } },
    });
    const highlights = await turnOn("search_monitor", { query: "news", maxCharacters: "2000" }, [
      noLeftovers,
      { status: 201, body: { id: "mon_1", webhookSecret: secret } },
    ]);
    await highlights.enabling;
    expect(highlights.requests[1]?.json).toMatchObject({
      search: { contents: { highlights: true } },
    });
    const huge = await turnOn(
      "search_monitor",
      { query: "news", contents: "text", maxCharacters: "1000001" },
      [],
    );
    await expect(huge.enabling).rejects.toThrow(
      "Most characters must be a whole number from 1 to 1000000.",
    );
    expect(huge.requests).toHaveLength(0);
    const field = nodeOf("exa.search_monitor")!.fields.find(
      (item) => item.name === "maxCharacters",
    );
    expect(field?.showWhen).toEqual({ field: "contents", equals: ["text"] });
    expect(field && "help" in field ? field.help : "").toContain("can be refused");
  });

  test("a schema whose type is not object is refused before calling Exa", async () => {
    const monitor = await turnOn(
      "search_monitor",
      { query: "news", answerFrom: "data", outputSchema: '{ "type": "text" }' },
      [],
    );
    await expect(monitor.enabling).rejects.toThrow('must be "object" or left out, not "text"');
    const page = await turnOn(
      "page_change",
      { urls: "a.com", outputSchema: '{ "type": "array", "items": { "type": "string" } }' },
      [],
    );
    await expect(page.enabling).rejects.toThrow('must be "object" or left out, not "array"');
    expect([...monitor.requests, ...page.requests]).toHaveLength(0);
    const missing = await turnOn("search_monitor", { query: "news", answerFrom: "data" }, []);
    await expect(missing.enabling).rejects.toThrow("Enter a schema for the data");
  });

  test("a schema that already says object is sent as an object schema", async () => {
    const { enabling, requests } = await turnOn(
      "search_monitor",
      {
        query: "news",
        answerFrom: "data",
        outputSchema: '{ "type": "object", "properties": { "a": { "type": "string" } } }',
      },
      [noLeftovers, { status: 201, body: { id: "mon_1", webhookSecret: secret } }],
    );
    await enabling;
    expect(requests[1]?.json).toMatchObject({
      outputSchema: { type: "object", properties: { a: { type: "string" } } },
    });
  });

  test("turning it on deletes monitors an earlier activation left behind", async () => {
    const { enabling, requests } = await turnOn("search_monitor", { query: "news" }, [
      {
        body: {
          data: [
            { id: "mon_old", metadata: monitorMetadata },
            { id: "mon/other", metadata: { createdBy: "chainos", chainosHook: "else" } },
            { id: "mon_plain", metadata: null },
          ],
          hasMore: true,
          nextCursor: "c1",
        },
      },
      { body: { data: [{ id: "mon_older", metadata: monitorMetadata }], hasMore: false } },
      { status: 200 },
      { status: 404 },
      { status: 201, body: { id: "mon_1", webhookSecret: secret } },
    ]);
    expect(await enabling).toEqual({ monitorId: "mon_1", secret });
    expect(requests.map((request) => [request.method ?? "GET", request.url])).toEqual([
      ["GET", monitorListUrl],
      ["GET", `${monitorListUrl}&cursor=c1`],
      ["DELETE", "https://api.exa.ai/monitors/mon_old"],
      ["DELETE", "https://api.exa.ai/monitors/mon_older"],
      ["POST", "https://api.exa.ai/monitors"],
    ]);
  });

  test("a failed cleanup does not block turning it on, unless the key is refused", async () => {
    const down = await turnOn("search_monitor", { query: "news" }, [
      { status: 500 },
      { status: 201, body: { id: "mon_1", webhookSecret: secret } },
    ]);
    expect(await down.enabling).toEqual({ monitorId: "mon_1", secret });
    const stuck = await turnOn("search_monitor", { query: "news" }, [
      { body: { data: [{ id: "mon_old", metadata: monitorMetadata }], hasMore: false } },
      { status: 503 },
      { status: 201, body: { id: "mon_1", webhookSecret: secret } },
    ]);
    expect(await stuck.enabling).toEqual({ monitorId: "mon_1", secret });
    const refused = await turnOn("search_monitor", { query: "news" }, [
      { status: 401, body: { error: "Invalid API key" } },
    ]);
    await expect(refused.enabling).rejects.toThrow("did not accept the API key");
    expect(refused.requests).toHaveLength(1);
  });

  test("a monitor without a secret fails and is deleted again", async () => {
    const { enabling, requests } = await turnOn("search_monitor", { query: "news" }, [
      noLeftovers,
      { status: 201, body: { id: "mon_1" } },
      {},
    ]);
    await expect(enabling).rejects.toThrow("signing secret");
    expect(requests[2]).toMatchObject({
      method: "DELETE",
      url: "https://api.exa.ai/monitors/mon_1",
    });
  });

  test("a private webhook address explains that ChainOS must be public", async () => {
    const { enabling } = await turnOn("search_monitor", { query: "news" }, [
      noLeftovers,
      {
        status: 400,
        body: {
          requestId: "r1",
          error: "webhook.url must be a public https URL",
          tag: "INVALID_REQUEST_BODY",
        },
      },
    ]);
    await expect(enabling).rejects.toThrow(
      "public https address, not localhost or a private network. Give ChainOS a public URL, then turn the workflow on again. Exa said: webhook.url must be a public https URL",
    );
    const local = await turnOn("search_monitor", { query: "news" }, [
      noLeftovers,
      { status: 400, body: { error: "Webhook URL cannot point to localhost" } },
    ]);
    await expect(local.enabling).rejects.toThrow("Exa said: Webhook URL cannot point to localhost");
  });

  test("other bad requests that mention webhooks keep Exa's own message", async () => {
    const { enabling } = await turnOn("search_monitor", { query: "news" }, [
      noLeftovers,
      {
        status: 400,
        body: {
          error: "outputSchema: property public is not allowed",
          tag: "INVALID_REQUEST_BODY",
        },
      },
    ]);
    await expect(enabling).rejects.toThrow(
      "Exa rejected the request: outputSchema: property public is not allowed (status 400).",
    );
    const webhook = await turnOn("search_monitor", { query: "news" }, [
      noLeftovers,
      { status: 400, body: { error: "webhook.events contains an unknown event" } },
    ]);
    await expect(webhook.enabling).rejects.toThrow(
      "Exa rejected the request: webhook.events contains an unknown event",
    );
  });

  test("a short rate limit on create is waited out once", async () => {
    const { enabling, requests } = await turnOn("search_monitor", { query: "news" }, [
      noLeftovers,
      { status: 429, headers: { "retry-after": "0" } },
      { status: 201, body: { id: "mon_1", webhookSecret: secret } },
    ]);
    expect(await enabling).toEqual({ monitorId: "mon_1", secret });
    expect(requests).toHaveLength(3);
  });

  test("other failures keep the usual message", async () => {
    const { enabling } = await turnOn("search_monitor", { query: "news" }, [
      { status: 401, body: { error: "Invalid API key", tag: "INVALID_API_KEY" } },
    ]);
    await expect(enabling).rejects.toThrow("did not accept the API key");
  });

  test("turning it off fails on errors other than not found", async () => {
    const { definition, webhook } = webhookOf("search_monitor");
    const context = { installed: key, config: definition.config.parse({}), webhookUrl };
    const fake = fakeHttp([{ status: 500 }]);
    await expect(
      webhook.disable?.({ ...context, http: fake.http, state: monitorState } as never),
    ).rejects.toThrow("status 500");
    const odd = fakeHttp([{ status: 404 }]);
    await webhook.disable?.({
      ...context,
      http: odd.http,
      state: { monitorId: "mon/1?x", secret },
    } as never);
    expect(odd.requests[0]).toMatchObject({
      method: "DELETE",
      url: "https://api.exa.ai/monitors/mon%2F1%3Fx",
      timeoutMs: 10_000,
    });
    const none = fakeHttp([]);
    await webhook.disable?.({ ...context, http: none.http, state: null } as never);
    expect(none.requests).toHaveLength(0);
  });

  test("a signed run starts the workflow with the results", async () => {
    expect(await deliver("search_monitor", searchRun())).toEqual({
      dedupeKey: "event_1",
      payload: {
        eventId: "event_1",
        eventType: "monitor.run.completed",
        monitorId: "mon_1",
        runId: "run_1",
        status: "completed",
        failReason: null,
        count: 1,
        results: [
          {
            title: "Guide",
            url: "https://example.com/guide",
            id: "https://example.com/guide",
            publishedDate: null,
            author: null,
            image: null,
            favicon: null,
            text: null,
            highlights: ["A passage."],
            summary: null,
          },
        ],
        output: "One new guide.",
        grounding: [
          {
            field: "content",
            citations: [{ url: "https://example.com/guide", title: null }],
            confidence: "high",
          },
        ],
        startedAt: "2026-12-23T09:00:00.000Z",
        completedAt: "2026-12-23T09:00:04.000Z",
        createdAt: "2026-12-23T09:00:05.000Z",
      },
    });
  });

  test("the signature, the timestamp and the activation are checked", async () => {
    const body = searchRun();
    const unauthorized = { response: { status: 401 } };
    expect(
      await deliver("search_monitor", body, { text: `${JSON.stringify(body)} ` }),
    ).toMatchObject(unauthorized);
    expect(await deliver("search_monitor", body, { key: "other" })).toMatchObject(unauthorized);
    expect(await deliver("search_monitor", body, { at: Date.now() - 301_000 })).toMatchObject(
      unauthorized,
    );
    expect(await deliver("search_monitor", body, { at: Date.now() + 301_000 })).toMatchObject(
      unauthorized,
    );
    const inactive = await deliver("search_monitor", body, { state: null });
    expect(inactive).toMatchObject(unauthorized);
    expect(JSON.stringify(inactive)).toContain("turn it on");
    expect(
      await deliver("search_monitor", body, { headers: { "exa-signature": "t=1" } }),
    ).toMatchObject(unauthorized);
    const { definition, webhook } = webhookOf("search_monitor");
    expect(
      await webhook.parse({
        request: { method: "POST", headers: {}, query: {}, body, text: JSON.stringify(body) },
        config: definition.config.parse({}),
        installed: key,
        state: monitorState,
      }),
    ).toMatchObject(unauthorized);
  });

  test("a delivery may carry several signatures", async () => {
    const body = searchRun();
    const { text, header } = await signed(body);
    const { definition, webhook } = webhookOf("search_monitor");
    const [timestamp, v1] = header.split(",");
    const result = await webhook.parse({
      request: {
        method: "POST",
        headers: { "exa-signature": `${timestamp},v1=${"0".repeat(64)},${v1}` },
        query: {},
        body,
        text,
      },
      config: definition.config.parse({}),
      installed: key,
      state: monitorState,
    });
    expect(result).toHaveProperty("payload");
  });

  test("other events, monitors, formats and failed runs are skipped", async () => {
    expect(await deliver("search_monitor", searchRun({}, "monitor.run.created"))).toEqual(skipped);
    expect(await deliver("search_monitor", searchRun({ monitorId: "mon_2" }))).toEqual(skipped);
    expect(await deliver("search_monitor", searchRun({ status: "failed", output: null }))).toEqual(
      skipped,
    );
    expect(await deliver("search_monitor", searchRun({ type: "url" }))).toEqual(skipped);
    expect(
      await deliver("search_monitor", searchRun(), {
        headers: { "exa-webhook-format": "websets-event.v1" },
      }),
    ).toEqual(skipped);
    expect(
      await deliver("search_monitor", searchRun(), {
        headers: { "exa-webhook-format": "monitor-event.v1" },
      }),
    ).toHaveProperty("payload");
    const { type: _type, ...untyped } = searchRun().data;
    expect(await deliver("search_monitor", { ...searchRun(), data: untyped })).toHaveProperty(
      "payload",
    );
  });

  test("a failed run starts the workflow only when asked to, with the reason", async () => {
    const failed = searchRun({
      status: "failed",
      output: null,
      failReason: "insufficient_credits",
    });
    expect(await deliver("search_monitor", failed)).toEqual(skipped);
    expect(
      await deliver("search_monitor", failed, { config: { onFailure: "start", start: "results" } }),
    ).toMatchObject({
      payload: {
        status: "failed",
        failReason: "insufficient_credits",
        count: 0,
        results: [],
        output: null,
      },
    });
    const field = nodeOf("exa.search_monitor")!.fields.find((item) => item.name === "onFailure");
    expect(field?.label).toBe("When a check fails");
  });

  test("an empty run starts the workflow only when asked to", async () => {
    const empty = searchRun({ output: { results: [], content: null } });
    expect(await deliver("search_monitor", empty)).toMatchObject({
      payload: { count: 0, results: [], output: null },
    });
    expect(await deliver("search_monitor", empty, { config: { start: "results" } })).toEqual(
      skipped,
    );
  });
});

describe("exa page change trigger", () => {
  test("turning it on creates a URL monitor for one or several pages", async () => {
    const one = await turnOn(
      "page_change",
      {
        urls: "example.com/pricing",
        period: "1h",
        instructions: "Only price changes",
        outputSchema: '{ "properties": { "price": { "type": "string" } } }',
      },
      [noLeftovers, { status: 201, body: { id: "mon_1", type: "url", webhookSecret: secret } }],
    );
    expect(await one.enabling).toEqual({ monitorId: "mon_1", secret });
    expect(one.requests[0]?.url).toBe(monitorListUrl);
    expect(one.requests[1]?.json).toEqual({
      type: "url",
      name: "ChainOS: https://example.com/pricing",
      url: "https://example.com/pricing",
      instructions: "Only price changes",
      outputSchema: { type: "object", properties: { price: { type: "string" } } },
      trigger: { type: "interval", period: "1h" },
      webhook: { url: webhookUrl, events: ["monitor.run.completed"] },
      metadata: monitorMetadata,
    });

    const several = await turnOn(
      "page_change",
      { urls: "https://example.com/a\nhttps://example.com/b" },
      [noLeftovers, { status: 201, body: { id: "mon_2", webhookSecret: secret } }],
    );
    await several.enabling;
    expect(several.requests[1]?.json).toMatchObject({
      name: "ChainOS: https://example.com/a and 1 more",
      urls: ["https://example.com/a", "https://example.com/b"],
      trigger: { type: "interval", period: "1d" },
    });
    expect(several.requests[1]?.json).not.toHaveProperty("url");
  });

  test("too long instructions or too many URLs fail before calling Exa", async () => {
    const long = await turnOn("page_change", { urls: "a.com", instructions: "x".repeat(4097) }, []);
    await expect(long.enabling).rejects.toThrow(
      "Keep Only report these changes to 4096 characters or fewer.",
    );
    const urls = Array.from({ length: 101 }, (_, index) => `https://example.com/${index}`).join(
      "\n",
    );
    const many = await turnOn("page_change", { urls }, []);
    await expect(many.enabling).rejects.toThrow("at most 100");
    expect(long.requests).toHaveLength(0);
  });

  test("a check with a change lists the changes and every page", async () => {
    const body = urlRun([changedPage, { ...unchangedPage, error: { tag: "CRAWL_TIMEOUT" } }]);
    expect(await deliver("page_change", body)).toEqual({
      dedupeKey: "event_2",
      payload: {
        eventId: "event_2",
        eventType: "monitor.run.completed",
        monitorId: "mon_1",
        runId: "run_2",
        status: "completed",
        failReason: null,
        changed: true,
        changedCount: 1,
        changes: [
          {
            url: "https://example.com/pricing",
            content: "Pro went to $25.",
            diff: "- $20\n+ $25",
            fetchedAt: "2026-12-23T09:00:02.000Z",
            previousFetchedAt: "2026-12-22T09:00:02.000Z",
          },
        ],
        pages: [
          {
            url: "https://example.com/pricing",
            hasChange: true,
            statusCode: 200,
            fetchedAt: "2026-12-23T09:00:02.000Z",
            previousFetchedAt: "2026-12-22T09:00:02.000Z",
            error: null,
          },
          {
            url: "https://example.com/about",
            hasChange: false,
            statusCode: 200,
            fetchedAt: "2026-12-23T09:00:01.000Z",
            previousFetchedAt: "2026-12-22T09:00:01.000Z",
            error: "CRAWL_TIMEOUT",
          },
        ],
        hasMore: false,
        completedAt: "2026-12-23T09:00:04.000Z",
        createdAt: "2026-12-23T09:00:05.000Z",
      },
    });
  });

  test("a check without changes starts the workflow only when asked to", async () => {
    const quiet = urlRun([unchangedPage]);
    expect(await deliver("page_change", quiet)).toEqual(skipped);
    expect(await deliver("page_change", quiet, { config: { start: "every" } })).toMatchObject({
      payload: { changed: false, changedCount: 0, changes: [] },
    });
    const more = urlRun([unchangedPage], {
      output: { results: [unchangedPage], hasMore: true, nextCursor: "c1" },
    });
    expect(await deliver("page_change", more)).toMatchObject({
      payload: { changed: false, hasMore: true },
    });
  });

  test("a Page Changed schema is wrapped as an object and URLs keep their commas", async () => {
    const { enabling, requests } = await turnOn(
      "page_change",
      {
        urls: "https://shop.example/p?ids=1,2",
        outputSchema: { properties: { price: { type: "number" } }, required: ["price"] },
      },
      [noLeftovers, { status: 201, body: { id: "mon_1", webhookSecret: secret } }],
    );
    await enabling;
    expect(requests[1]?.json).toMatchObject({
      url: "https://shop.example/p?ids=1,2",
      outputSchema: {
        type: "object",
        properties: { price: { type: "number" } },
        required: ["price"],
      },
    });
  });

  test("a failed check starts the workflow only when asked to", async () => {
    const failed = urlRun([], { status: "failed", output: null, failReason: "api_key_invalid" });
    expect(await deliver("page_change", failed)).toEqual(skipped);
    expect(await deliver("page_change", failed, { config: { onFailure: "start" } })).toMatchObject({
      payload: {
        status: "failed",
        failReason: "api_key_invalid",
        changed: false,
        changes: [],
        pages: [],
      },
    });
  });

  test("search runs, other monitors and failed checks are skipped", async () => {
    expect(await deliver("page_change", searchRun())).toEqual(skipped);
    expect(await deliver("page_change", urlRun([changedPage], { monitorId: "mon_9" }))).toEqual(
      skipped,
    );
    expect(
      await deliver("page_change", urlRun([], { status: "failed", output: null }), {
        config: { start: "every" },
      }),
    ).toEqual(skipped);
  });
});

describe("exa webset event trigger", () => {
  test("turning it on adds a team webhook and turning it off removes it", async () => {
    const { context, enabling, requests, webhook } = await turnOn(
      "webset_event",
      { event: "webset.idle" },
      [noLeftovers, { body: { id: "wh_1", object: "webhook", secret } }, { status: 404 }],
    );
    const state = await enabling;
    expect(state).toEqual(websetState);
    expect(requests[0]).toMatchObject({ url: webhookListUrl, headers: auth });
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: "https://api.exa.ai/websets/v0/webhooks",
      headers: auth,
      json: { events: ["webset.idle"], url: webhookUrl, metadata: { createdBy: "chainos" } },
    });
    await webhook.disable?.({ ...context, state: state ?? null } as never);
    expect(requests[2]).toMatchObject({
      method: "DELETE",
      url: "https://api.exa.ai/websets/v0/webhooks/wh_1",
    });
  });

  test("turning it on removes webhooks to the same address that were left behind", async () => {
    const { enabling, requests } = await turnOn("webset_event", {}, [
      {
        body: {
          data: [
            { id: "wh_old", url: webhookUrl },
            { id: "wh_other", url: "https://other.example/hook" },
          ],
          hasMore: true,
          nextCursor: "c 1",
        },
      },
      { body: { data: [{ id: "wh_older", url: webhookUrl }], hasMore: false, nextCursor: null } },
      {},
      { status: 404 },
      { body: { id: "wh_1", secret } },
    ]);
    expect(await enabling).toEqual(websetState);
    expect(requests.map((request) => [request.method ?? "GET", request.url])).toEqual([
      ["GET", webhookListUrl],
      ["GET", `${webhookListUrl}&cursor=c%201`],
      ["DELETE", "https://api.exa.ai/websets/v0/webhooks/wh_old"],
      ["DELETE", "https://api.exa.ai/websets/v0/webhooks/wh_older"],
      ["POST", "https://api.exa.ai/websets/v0/webhooks"],
    ]);
  });

  test("listing webhooks stops after a few pages and a failed list does not block", async () => {
    const endless = Array.from({ length: 5 }, (_, index) => ({
      body: { data: [], hasMore: true, nextCursor: `c${index}` },
    }));
    const { enabling, requests } = await turnOn("webset_event", {}, [
      ...endless,
      { body: { id: "wh_1", secret } },
    ]);
    expect(await enabling).toEqual(websetState);
    expect(requests).toHaveLength(6);
    const down = await turnOn("webset_event", {}, [
      { status: 502 },
      { body: { id: "wh_1", secret } },
    ]);
    expect(await down.enabling).toEqual(websetState);
  });

  test("a webhook without a secret fails", async () => {
    const { enabling, requests } = await turnOn("webset_event", {}, [
      noLeftovers,
      { body: { id: "wh_1", secret: null } },
      {},
    ]);
    await expect(enabling).rejects.toThrow("signing secret");
    expect(requests[2]).toMatchObject({
      method: "DELETE",
      url: "https://api.exa.ai/websets/v0/webhooks/wh_1",
    });
  });

  test("a new item is shaped and filtered by webset", async () => {
    const body = websetEvent("webset.item.created", item);
    const expected = {
      dedupeKey: "event_3",
      payload: {
        eventId: "event_3",
        eventType: "webset.item.created",
        websetId: "webset_1",
        createdAt: "2026-12-23T09:00:05.000Z",
        item: websetItemOf(item),
        webset: null,
        search: null,
      },
    };
    expect(await deliver("webset_event", body, { state: websetState })).toEqual(expected);
    expect(
      await deliver("webset_event", body, { state: websetState, config: { webset: "webset_1" } }),
    ).toEqual(expected);
    expect(
      await deliver("webset_event", body, { state: websetState, config: { webset: "webset_2" } }),
    ).toEqual(skipped);
    expect(
      await deliver("webset_event", body, {
        state: websetState,
        headers: { "exa-webhook-format": "monitor-event.v1" },
      }),
    ).toEqual(skipped);
  });

  test("an item is shaped like a listed item, with enrichments by ID", async () => {
    const result = await deliver("webset_event", websetEvent("webset.item.created", item), {
      state: websetState,
    });
    expect(result).toMatchObject({
      payload: {
        item: {
          id: "witem_1",
          name: "Example Inc",
          properties: { name: "Example Inc" },
          enrichments: { we_1: "Ada" },
          enrichmentList: [{ id: "we_1", title: "we_1", value: "Ada", result: ["Ada"] }],
          criteria: [{ criterion: "Is software", satisfied: "yes", reasoning: "It says so." }],
          matched: true,
        },
      },
    });
  });

  test("an item event is filtered by the webset ID, not the external ID", async () => {
    const body = websetEvent("webset.item.enriched", { ...item, externalId: "crm-42" });
    const config = { event: "webset.item.enriched" };
    expect(
      await deliver("webset_event", body, {
        state: websetState,
        config: { ...config, webset: "webset_1" },
      }),
    ).toHaveProperty("payload");
    expect(
      await deliver("webset_event", body, {
        state: websetState,
        config: { ...config, webset: "crm-42" },
      }),
    ).toEqual(skipped);
    const field = nodeOf("exa.webset_event")!.fields.find((entry) => entry.name === "webset");
    expect(field && "help" in field ? field.help : "").toContain("not the external ID");
  });

  test("an enriched item needs the enriched event", async () => {
    const body = websetEvent("webset.item.enriched", item);
    expect(await deliver("webset_event", body, { state: websetState })).toEqual(skipped);
    expect(
      await deliver("webset_event", body, {
        state: websetState,
        config: { event: "webset.item.enriched" },
      }),
    ).toMatchObject({ payload: { eventType: "webset.item.enriched", item: { id: "witem_1" } } });
  });

  test("a finished webset matches its ID or external ID", async () => {
    const body = websetEvent("webset.idle", {
      id: "webset_1",
      object: "webset",
      status: "idle",
      externalId: "crm-42",
      title: "Startups",
      metadata: { team: "growth" },
      dashboardUrl: "https://websets.exa.ai/webset_1",
      searches: [],
      createdAt: "2026-12-23T08:00:00.000Z",
      updatedAt: "2026-12-23T09:00:00.000Z",
    });
    const config = { event: "webset.idle" };
    expect(await deliver("webset_event", body, { state: websetState, config })).toEqual({
      dedupeKey: "event_3",
      payload: {
        eventId: "event_3",
        eventType: "webset.idle",
        websetId: "webset_1",
        createdAt: "2026-12-23T09:00:05.000Z",
        item: null,
        webset: {
          id: "webset_1",
          status: "idle",
          finished: true,
          title: "Startups",
          externalId: "crm-42",
          metadata: { team: "growth" },
          dashboardUrl: "https://websets.exa.ai/webset_1",
          searches: [],
          enrichments: [],
          createdAt: "2026-12-23T08:00:00.000Z",
          updatedAt: "2026-12-23T09:00:00.000Z",
        },
        search: null,
      },
    });
    expect(
      await deliver("webset_event", body, {
        state: websetState,
        config: { ...config, webset: "crm-42" },
      }),
    ).toHaveProperty("payload");
    expect(
      await deliver("webset_event", body, {
        state: websetState,
        config: { ...config, webset: "webset_2" },
      }),
    ).toEqual(skipped);
  });

  test("a finished search is shaped", async () => {
    const body = websetEvent("webset.search.completed", {
      id: "ws_1",
      object: "webset_search",
      websetId: "webset_1",
      status: "completed",
      query: "Startups",
      entity: { type: "company" },
      criteria: [{ description: "Is software", successRate: 40 }],
      count: 10,
      progress: { found: 10, analyzed: 25, completion: 100, timeLeft: null },
      canceledReason: null,
      createdAt: "2026-12-23T08:00:00.000Z",
      updatedAt: "2026-12-23T09:00:00.000Z",
    });
    expect(
      await deliver("webset_event", body, {
        state: websetState,
        config: { event: "webset.search.completed", webset: "webset_1" },
      }),
    ).toEqual({
      dedupeKey: "event_3",
      payload: {
        eventId: "event_3",
        eventType: "webset.search.completed",
        websetId: "webset_1",
        createdAt: "2026-12-23T09:00:05.000Z",
        item: null,
        webset: null,
        search: {
          id: "ws_1",
          status: "completed",
          query: "Startups",
          entityType: "company",
          criteria: [{ description: "Is software", successRate: 40 }],
          count: 10,
          found: 10,
          analyzed: 25,
          completion: 100,
          canceledReason: null,
          createdAt: "2026-12-23T08:00:00.000Z",
          updatedAt: "2026-12-23T09:00:00.000Z",
        },
      },
    });
  });

  test("an unactivated or wrongly signed delivery is refused", async () => {
    const body = websetEvent("webset.item.created", item);
    expect(await deliver("webset_event", body, { state: null })).toMatchObject({
      response: { status: 401 },
    });
    expect(await deliver("webset_event", body, { state: websetState, key: "other" })).toMatchObject(
      { response: { status: 401 } },
    );
  });

  test("the documented shape follows the chosen event", () => {
    const node = nodeOf("exa.webset_event")!;
    const idle = node.outputShape({ event: "webset.idle" });
    expect(idle?.fields?.webset?.type).toBe("object");
    expect(idle?.fields?.item?.type).toBe("null");
    expect(node.sampleOutput({ event: "webset.search.completed" })).toMatchObject({
      eventType: "webset.search.completed",
      item: null,
      webset: null,
      search: { id: "wsearch_01jx0q0b0d6xhhp7m5vfw6r1g4" },
    });
    const added = node.sampleOutput({ event: "webset.item.created" }) as { item: JsonValue };
    expect(node.outputShape({ event: "webset.item.created" })?.fields?.item?.type).toBe("object");
    expect(added.item).toMatchObject({
      enrichments: { wenrich_01jx0q0b0d6xhhp7m5vfw6r1g3: "ada@acme.example" },
    });
    expect(websetOf({}).metadata).toEqual({});
    expect(websetSearchOf(null).id).toBe("");
  });
});
