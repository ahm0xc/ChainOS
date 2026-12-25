import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { callExa, pollUntil, readAgentRun, readWebset, statusOf } from "./api.ts";
import { websetItemOf } from "./websets.ts";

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

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = key,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const fake = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http: fake.http,
    limits: defaultLimits,
    files: createPluginFiles({ limits: defaultLimits }),
  } as never);
  return { output: result.output as Record<string, JsonValue>, ...fake };
}

const searchReply: { [key: string]: JsonValue } = {
  requestId: "req1",
  searchTime: 812.5,
  costDollars: { total: 0.007, search: { neural: 0.007 } },
  results: [
    {
      title: "A Guide to Web Scraping",
      url: "https://example.com/guide",
      id: "https://example.com/guide",
      publishedDate: "2026-11-02T00:00:00.000Z",
      author: "Ada",
      highlights: ["Collect data politely.", 3],
      entities: [],
    },
    { url: "https://example.org/b" },
  ],
};

const emptyResult = {
  title: null,
  url: "https://example.org/b",
  id: null,
  publishedDate: null,
  author: null,
  image: null,
  favicon: null,
  text: null,
  highlights: [],
  summary: null,
};

describe("exa plugin", () => {
  test("is registered with raised http limits and an api key install", () => {
    const plugin = plugins.find((item) => item.id === "exa");
    expect(plugin?.hosts).toEqual(["api.exa.ai"]);
    expect(plugin?.http.maxTimeoutMs).toBe(310_000);
    const install = installOf("exa", "api_key");
    expect(install?.fields.map((field) => field.name)).toEqual(["apiKey"]);
    expect(install?.setupGuide).toBe("/general/plugins/exa/#set-up");
  });

  test("the install test lists monitors with the key", async () => {
    const fake = fakeHttp([{ body: { data: [], hasMore: false } }]);
    const message = await installOf("exa", "api_key")?.test?.({
      values: key,
      http: fake.http,
      net: noNet,
    });
    expect(message).toBe("Connected to Exa.");
    expect(fake.requests).toEqual([
      { url: "https://api.exa.ai/monitors?limit=1", headers: auth, failOnErrorStatus: false },
    ]);
  });

  test("the install test explains a key Exa does not accept", async () => {
    const fake = fakeHttp([
      { status: 401, body: { requestId: "r", error: "Invalid API key", tag: "INVALID_API_KEY" } },
    ]);
    await expect(
      installOf("exa", "api_key")!.test!({ values: key, http: fake.http, net: noNet }),
    ).rejects.toThrow("Exa did not accept the API key");
    const forbidden = fakeHttp([{ status: 403, body: { tag: "FEATURE_DISABLED" } }]);
    expect(
      await installOf("exa", "api_key")!.test!({ values: key, http: forbidden.http, net: noNet }),
    ).toBe("Connected to Exa.");
  });

  test("search sends the query, filters and contents options", async () => {
    const schema = { properties: { companies: { type: "array", items: { type: "string" } } } };
    const { output, requests } = await runAction(
      "exa.search",
      {
        query: " workflow tools ",
        type: "deep",
        numResults: "25",
        includeDomains: "github.com\nnews.ycombinator.com",
        excludeDomains: "pinterest.com",
        startPublishedDate: "2026-01-31",
        endPublishedDate: "2026-12-01T12:00:00Z",
        contents: "text",
        maxCharacters: "2000",
        maxAgeHours: "0",
        country: "de",
        answerFrom: "data",
        outputSchema: JSON.stringify(schema),
        safeSearch: "yes",
      },
      [
        {
          body: {
            ...searchReply,
            output: {
              content: { companies: ["Acme"] },
              grounding: [
                {
                  field: "companies[0]",
                  citations: [{ url: "https://example.com/guide", title: "Guide" }],
                  confidence: "high",
                },
              ],
            },
          },
        },
      ],
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://api.exa.ai/search",
        headers: auth,
        json: {
          query: "workflow tools",
          type: "deep",
          numResults: 25,
          includeDomains: ["github.com", "news.ycombinator.com"],
          excludeDomains: ["pinterest.com"],
          startPublishedDate: "2026-01-31T00:00:00.000Z",
          endPublishedDate: "2026-12-01T12:00:00.000Z",
          userLocation: "DE",
          moderation: true,
          contents: { text: { maxCharacters: 2000 }, maxAgeHours: 0 },
          outputSchema: { type: "object", ...schema },
        },
        timeoutMs: 120_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toEqual({
      count: 2,
      results: [
        {
          title: "A Guide to Web Scraping",
          url: "https://example.com/guide",
          id: "https://example.com/guide",
          publishedDate: "2026-11-02T00:00:00.000Z",
          author: "Ada",
          image: null,
          favicon: null,
          text: null,
          highlights: ["Collect data politely."],
          summary: null,
        },
        emptyResult,
      ],
      output: { companies: ["Acme"] },
      grounding: [
        {
          field: "companies[0]",
          citations: [{ url: "https://example.com/guide", title: "Guide" }],
          confidence: "high",
        },
      ],
      searchTimeMs: 812.5,
      costDollars: 0.007,
      requestId: "req1",
    });
  });

  test("search defaults to highlights and leaves the rest out", async () => {
    const { requests, output } = await runAction("exa.search", { query: "exa" }, [{ body: {} }]);
    expect(requests[0]?.json).toEqual({
      query: "exa",
      type: "auto",
      numResults: 10,
      contents: { highlights: true },
    });
    expect(requests[0]?.timeoutMs).toBe(60_000);
    expect(output).toEqual({
      count: 0,
      results: [],
      output: null,
      grounding: [],
      searchTimeMs: null,
      costDollars: null,
      requestId: null,
    });
  });

  test("search asks for summaries, text answers or nothing", async () => {
    const summary = await runAction(
      "exa.search",
      { query: "exa", contents: "summary", summaryQuery: "What do they sell?", answerFrom: "text" },
      [{ body: { results: [{ url: "https://a.com", summary: "They sell search." }] } }],
    );
    expect(summary.requests[0]?.json).toMatchObject({
      contents: { summary: { query: "What do they sell?" } },
      outputSchema: { type: "text" },
    });
    expect((summary.output.results as JsonValue[])[0]).toMatchObject({
      summary: "They sell search.",
    });
    const nothing = await runAction("exa.search", { query: "exa", contents: "none" }, [{}]);
    expect(nothing.requests[0]?.json).toMatchObject({
      contents: { text: false, highlights: false },
    });
  });

  test("the fastest search type refuses what it cannot do", async () => {
    const search = nodeOf("exa.search")!;
    const lite = { query: "exa", type: "lite" };
    expect(search.validate({ ...lite, contents: "summary" })).toContain("Fastest reads only");
    expect(search.validate({ ...lite, answerFrom: "text" })).toContain("Fastest reads only");
    expect(search.validate({ ...lite, maxAgeHours: "1" })).toContain("Fastest reads only");
    expect(search.validate({ ...lite, contents: "none", maxAgeHours: "1" })).toBeNull();
    expect(search.validate(lite)).toBeNull();
    await expect(runAction("exa.search", { ...lite, answerFrom: "text" })).rejects.toThrow(
      "Fastest reads only",
    );
    const { requests } = await runAction("exa.search", { ...lite, maxCharacters: "500" }, [{}]);
    expect(requests[0]?.json).toEqual({
      query: "exa",
      type: "lite",
      numResults: 10,
      contents: { highlights: { maxCharacters: 500 } },
    });
    expect(requests[0]?.timeoutMs).toBe(15_000);
  });

  test("search checks its input", async () => {
    const config = { query: "exa" };
    const search = nodeOf("exa.search")!;
    expect(search.validate({})).toBe("Enter what to search for.");
    expect(search.validate({ ...config, answerFrom: "data" })).toBe(
      "Enter a schema for the data, or choose A short text.",
    );
    await expect(runAction("exa.search", { ...config, numResults: "101" })).rejects.toThrow(
      "Most results must be a whole number from 1 to 100",
    );
    await expect(
      runAction("exa.search", { ...config, startPublishedDate: "last week" }),
    ).rejects.toThrow("Published after must be a date");
    await expect(runAction("exa.search", { ...config, country: "Germany" })).rejects.toThrow(
      "not a country code",
    );
    await expect(runAction("exa.search", { ...config, maxAgeHours: "-2" })).rejects.toThrow(
      "Accept a cached copy up to must be a whole number from -1 to 720",
    );
    await expect(
      runAction("exa.search", { ...config, answerFrom: "data", outputSchema: "{ nope" }),
    ).rejects.toThrow("The schema is not valid JSON");
    await expect(
      runAction("exa.search", { ...config, answerFrom: "data", outputSchema: "[1]" }),
    ).rejects.toThrow("must be a JSON Schema object");
  });

  test("errors are explained in plain words", async () => {
    const config = { query: "exa" };
    await expect(runAction("exa.search", config, [], {})).rejects.toThrow("no API key");
    await expect(
      runAction("exa.search", config, [
        { status: 401, body: { error: "Invalid API key", tag: "INVALID_API_KEY" } },
      ]),
    ).rejects.toThrow("Exa did not accept the API key");
    await expect(
      runAction("exa.search", config, [{ status: 402, body: { tag: "X402_PAYMENT_REQUIRED" } }]),
    ).rejects.toThrow("Exa did not receive an API key");
    await expect(
      runAction("exa.search", config, [
        {
          status: 402,
          body: { statusCode: 402, message: "Budget hit", error: "API_KEY_BUDGET_EXCEEDED" },
        },
      ]),
    ).rejects.toThrow("used up its spending limit");
    await expect(
      runAction("exa.search", config, [{ status: 402, body: { tag: "NO_MORE_CREDITS" } }]),
    ).rejects.toThrow("run out of credits");
    await expect(
      runAction("exa.search", config, [
        { status: 403, body: { error: "Query was blocked", tag: "PROHIBITED_CONTENT" } },
      ]),
    ).rejects.toThrow("Exa refused the request: Query was blocked");
    await expect(runAction("exa.search", config, [{ status: 429 }])).rejects.toThrow(
      "rate limiting",
    );
    await expect(runAction("exa.search", config, [{ status: 503 }])).rejects.toThrow("overloaded");
    await expect(
      runAction("exa.search", config, [
        {
          status: 400,
          body: { error: "Invalid request body | numResults too big", tag: "INVALID_REQUEST_BODY" },
        },
      ]),
    ).rejects.toThrow(
      "Exa rejected the request: Invalid request body | numResults too big (status 400).",
    );
    await expect(
      runAction("exa.search", config, [
        {
          status: 400,
          body: { error: { type: "INVALID_REQUEST", code: "INVALID_REQUEST", message: "Bad" } },
        },
      ]),
    ).rejects.toThrow("Exa rejected the request: Bad (status 400).");
    await expect(
      runAction("exa.search", config, [{ status: 409, body: { message: "Already exists" } }]),
    ).rejects.toThrow("Exa could not do this right now: Already exists");
  });

  test("a short rate limit is waited out once", async () => {
    const { requests, output } = await runAction("exa.search", { query: "exa" }, [
      { status: 429, headers: { "retry-after": "0" } },
      { body: searchReply },
    ]);
    expect(requests).toHaveLength(2);
    expect(output.count).toBe(2);
    await expect(
      runAction("exa.search", { query: "exa" }, [
        { status: 429, headers: { "retry-after": "0" } },
        { status: 429, headers: { "retry-after": "0" } },
      ]),
    ).rejects.toThrow("rate limiting");
    await expect(
      runAction("exa.search", { query: "exa" }, [
        { status: 429, headers: { "retry-after": "60" } },
      ]),
    ).rejects.toThrow("rate limiting");
  });

  test("get contents reads the URLs and lists the ones that failed", async () => {
    const schema = { type: "object", properties: { product: { type: "string" } } };
    const { output, requests } = await runAction(
      "exa.get_contents",
      {
        urls: "example.com/pricing, https://example.com/missing\nhttps://example.com/bad",
        text: "yes",
        maxCharacters: "1000",
        highlights: "yes",
        highlightsQuery: "pricing",
        summary: "yes",
        summaryQuery: "What do they sell?",
        summarySchema: JSON.stringify(schema),
        maxAgeHours: "24",
        livecrawlTimeoutSeconds: "20",
        subpages: "2",
        subpageTarget: "pricing, docs",
      },
      [
        {
          body: {
            requestId: "req2",
            costDollars: { total: 0.003 },
            results: [
              {
                url: "https://example.com/pricing",
                title: "Pricing",
                text: "Plans",
                highlights: ["Team is $29"],
                summary: '{"product":"Search"}',
              },
              { url: "https://example.com/bad", summary: "not json" },
            ],
            statuses: [
              {
                id: "https://example.com/pricing",
                status: "success",
                source: "cached",
                error: null,
              },
              {
                id: "https://example.com/missing",
                status: "error",
                error: { tag: "CRAWL_NOT_FOUND", httpStatusCode: 404 },
              },
              { id: "https://example.com/bad", status: "success", source: "crawled" },
            ],
          },
        },
      ],
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://api.exa.ai/contents",
        headers: auth,
        json: {
          urls: [
            "https://example.com/pricing",
            "https://example.com/missing",
            "https://example.com/bad",
          ],
          text: { maxCharacters: 1000 },
          highlights: { query: "pricing" },
          summary: { query: "What do they sell?", schema },
          maxAgeHours: 24,
          livecrawlTimeout: 20_000,
          subpages: 2,
          subpageTarget: ["pricing", "docs"],
        },
        timeoutMs: 140_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toEqual({
      count: 2,
      results: [
        {
          title: "Pricing",
          url: "https://example.com/pricing",
          id: null,
          publishedDate: null,
          author: null,
          image: null,
          favicon: null,
          text: "Plans",
          highlights: ["Team is $29"],
          summary: { product: "Search" },
        },
        { ...emptyResult, url: "https://example.com/bad", summary: "not json" },
      ],
      failed: [{ url: "https://example.com/missing", error: "CRAWL_NOT_FOUND", httpStatus: 404 }],
      costDollars: 0.003,
      requestId: "req2",
    });
  });

  test("get contents defaults to the full text and checks its input", async () => {
    const { requests, output } = await runAction(
      "exa.get_contents",
      { urls: ["https://a.com", "https://a.com"] },
      [{ body: { results: [], statuses: [] } }],
    );
    expect(requests[0]?.json).toEqual({ urls: ["https://a.com"], text: true });
    expect(requests[0]?.timeoutMs).toBe(70_000);
    expect(output.failed).toEqual([]);
    const contents = nodeOf("exa.get_contents")!;
    expect(contents.validate({})).toBe("Enter at least one URL.");
    expect(contents.validate({ urls: "a.com", text: "no" })).toBe(
      "Choose at least one thing to read.",
    );
    const many = Array.from({ length: 101 }, (_, index) => `https://a.com/${index}`).join("\n");
    await expect(runAction("exa.get_contents", { urls: many })).rejects.toThrow(
      "Enter at most 100 URLs.",
    );
    await expect(
      runAction("exa.get_contents", { urls: "a.com", livecrawlTimeoutSeconds: "91" }),
    ).rejects.toThrow("Live read timeout must be a number from 1 to 90");
    await expect(
      runAction("exa.get_contents", { urls: "a.com", summary: "yes", summarySchema: "nope" }),
    ).rejects.toThrow("The summary schema is not valid JSON");
    await expect(
      runAction("exa.get_contents", { urls: "a.com" }, [{ status: 400, body: { error: "Bad" } }]),
    ).rejects.toThrow("Exa rejected the request: Bad (status 400).");
  });

  test("answer sends the question and shapes the citations", async () => {
    const schema = { type: "object", properties: { version: { type: "string" } } };
    const { output, requests } = await runAction(
      "exa.answer",
      {
        query: " Latest Node.js? ",
        model: "exa-research",
        systemPrompt: "Be brief.",
        outputSchema: schema,
        includeText: "yes",
      },
      [
        {
          body: {
            requestId: "req3",
            answer: { version: "24.1.0" },
            citations: [
              { title: "Node.js", url: "https://nodejs.org", text: "Download", id: "x" },
              { url: "https://example.com" },
            ],
            costDollars: { total: 0.005 },
          },
        },
      ],
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://api.exa.ai/answer",
        headers: auth,
        json: {
          query: "Latest Node.js?",
          model: "exa-research",
          systemPrompt: "Be brief.",
          outputSchema: schema,
          text: true,
        },
        timeoutMs: 310_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toEqual({
      answer: { version: "24.1.0" },
      citations: [
        {
          title: "Node.js",
          url: "https://nodejs.org",
          publishedDate: null,
          author: null,
          text: "Download",
        },
        { title: null, url: "https://example.com", publishedDate: null, author: null, text: null },
      ],
      costDollars: 0.005,
      requestId: "req3",
    });
  });

  test("answer defaults to the exa model and needs an answer back", async () => {
    const { requests, output } = await runAction("exa.answer", { query: "Why?" }, [
      { body: { answer: "Because." } },
    ]);
    expect(requests[0]?.json).toEqual({ query: "Why?", model: "exa" });
    expect(requests[0]?.timeoutMs).toBe(120_000);
    expect(output).toEqual({
      answer: "Because.",
      citations: [],
      costDollars: null,
      requestId: null,
    });
    expect(nodeOf("exa.answer")!.validate({})).toBe("Enter a question.");
    await expect(runAction("exa.answer", { query: "Why?" }, [{ body: {} }])).rejects.toThrow(
      "Exa did not return an answer.",
    );
  });

  test("pollUntil reads until the work is done or the wait is over", async () => {
    const statuses = ["running", "running", "completed"];
    let reads = 0;
    const done = await pollUntil({
      read: async () => statuses[reads++] ?? "completed",
      isRunning: (status) => status === "running",
      waitMs: 1000,
      pollMs: [1],
    });
    expect(done).toBe("completed");
    expect(reads).toBe(3);
    let slowReads = 0;
    const timedOut = await pollUntil({
      read: async () => {
        slowReads++;
        return "running";
      },
      isRunning: (status) => status === "running",
      waitMs: 0,
    });
    expect(timedOut).toBe("running");
    expect(slowReads).toBe(1);
  });
});

const runId = "agent_run_abc123";
const runUrl = `https://api.exa.ai/agent/runs/${runId}`;

const completedRun: { [key: string]: JsonValue } = {
  id: runId,
  object: "agent_run",
  status: "completed",
  stopReason: "schema_satisfied",
  createdAt: "2026-12-01T10:00:00.000Z",
  completedAt: "2026-12-01T10:01:00.000Z",
  error: null,
  output: {
    text: "Acme is in Berlin.",
    structured: { companies: [{ name: "Acme" }] },
    grounding: [
      { field: "companies[0]", citations: [{ url: "https://acme.example", title: "Acme" }] },
    ],
  },
  usage: { agentComputeUnits: 1.5, searches: 4, emails: 0, phoneNumbers: 0, dataSources: {} },
  costDollars: { total: 0.25, agentCompute: 0.15 },
};

const completedOutput = {
  id: runId,
  status: "completed",
  finished: true,
  stopReason: "schema_satisfied",
  text: "Acme is in Berlin.",
  data: { companies: [{ name: "Acme" }] },
  grounding: [
    {
      field: "companies[0]",
      citations: [{ url: "https://acme.example", title: "Acme" }],
      confidence: null,
    },
  ],
  error: null,
  costDollars: 0.25,
  usage: { agentComputeUnits: 1.5, searches: 4, emails: 0, phoneNumbers: 0 },
  createdAt: "2026-12-01T10:00:00.000Z",
  completedAt: "2026-12-01T10:01:00.000Z",
};

const websetId = "webset_abc123";
const websetUrl = `https://api.exa.ai/websets/v0/websets/${websetId}`;

const enrichments: JsonValue[] = [
  {
    id: "wenrich_email",
    object: "webset_enrichment",
    status: "completed",
    title: "CEO email",
    description: "Work email of the CEO",
    format: "email",
  },
  {
    id: "wenrich_size",
    status: "completed",
    title: null,
    description: "Number of employees",
    format: "number",
  },
  { id: "wenrich_stage", status: "pending", title: "Stage", format: "options" },
];

const companyItem: { [key: string]: JsonValue } = {
  id: "witem_company",
  object: "webset_item",
  source: "search",
  websetId,
  properties: {
    type: "company",
    url: "https://acme.example",
    description: "Acme builds workflow tools.",
    content: "Acme home page",
    company: { name: "Acme", location: "Berlin", employees: 42 },
  },
  evaluations: [
    { criterion: "Is in Europe", satisfied: "yes", reasoning: "Berlin.", references: [] },
    { criterion: "Raised a Series A", satisfied: "unclear", reasoning: null, references: [] },
  ],
  enrichments: [
    {
      object: "enrichment_result",
      status: "completed",
      format: "email",
      result: ["ada@acme.example", "ceo@acme.example"],
      reasoning: "Listed on the about page.",
      references: [{ title: "About", snippet: "Ada, CEO", url: "https://acme.example/about" }],
      enrichmentId: "wenrich_email",
    },
    {
      status: "completed",
      format: "number",
      result: ["1,200"],
      reasoning: null,
      references: [],
      enrichmentId: "wenrich_size",
    },
    {
      status: "pending",
      format: "options",
      result: null,
      reasoning: null,
      references: [],
      enrichmentId: "wenrich_stage",
    },
  ],
  createdAt: "2026-12-01T10:02:00.000Z",
  updatedAt: "2026-12-01T10:03:00.000Z",
};

const personItem: { [key: string]: JsonValue } = {
  id: "witem_person",
  properties: {
    type: "person",
    url: "https://linkedin.com/in/ada",
    description: "CEO of Acme.",
    person: { name: "Ada Lovelace", position: "CEO", company: { name: "Acme" } },
  },
  evaluations: [{ criterion: "Is a founder", satisfied: "no", reasoning: "Hired later." }],
  enrichments: null,
  createdAt: "2026-12-01T10:04:00.000Z",
};

const websetReply = (status: string, extra: { [key: string]: JsonValue } = {}) => ({
  id: websetId,
  object: "webset",
  status,
  externalId: "crm-1",
  title: "AI startups",
  dashboardUrl: `https://websets.exa.ai/${websetId}`,
  searches: [
    {
      id: "wsearch_1",
      status: status === "idle" ? "completed" : "running",
      query: "AI startups",
      count: 10,
      progress: { found: 2, analyzed: 30, completion: 20, timeLeft: 60 },
    },
  ],
  enrichments,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:05:00.000Z",
  ...extra,
});

describe("exa agent runs", () => {
  test("run agent starts a run and waits for it to finish", async () => {
    const schema = { type: "object", properties: { companies: { type: "array" } } };
    const { output, requests } = await runAction(
      "exa.run_agent",
      {
        query: " Find workflow startups ",
        effort: "high",
        systemPrompt: "Official sites only.",
        outputSchema: JSON.stringify(schema),
        records: '[{ "company": "Acme" }]',
        maxCostDollars: "12.5",
      },
      [{ body: { id: runId, status: "queued" } }, { body: completedRun }],
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://api.exa.ai/agent/runs",
        headers: auth,
        json: {
          query: "Find workflow startups",
          effort: "high",
          systemPrompt: "Official sites only.",
          outputSchema: schema,
          input: { data: [{ company: "Acme" }] },
          budget: { maxCostDollars: 12.5 },
        },
        timeoutMs: 60_000,
        failOnErrorStatus: false,
      },
      { url: runUrl, headers: auth, timeoutMs: 30_000, failOnErrorStatus: false },
    ]);
    expect(output).toEqual(completedOutput);
  });

  test("run agent returns the queued run right away when it does not wait", async () => {
    const { output, requests } = await runAction(
      "exa.run_agent",
      { query: "Find startups", wait: "no", records: { company: "Acme" } },
      [{ body: { id: runId, status: "queued", createdAt: "2026-12-01T10:00:00.000Z" } }],
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.json).toEqual({
      query: "Find startups",
      effort: "auto",
      input: { data: [{ company: "Acme" }] },
    });
    expect(output).toEqual({
      id: runId,
      status: "queued",
      finished: false,
      stopReason: null,
      text: null,
      data: null,
      grounding: [],
      error: null,
      costDollars: null,
      usage: { agentComputeUnits: null, searches: null, emails: null, phoneNumbers: null },
      createdAt: "2026-12-01T10:00:00.000Z",
      completedAt: null,
    });
  });

  test("run agent fails with Exa's message when the run fails", async () => {
    const failed = {
      id: runId,
      status: "failed",
      stopReason: "error",
      error: { type: "SERVER_ERROR", code: "TIMEOUT", message: "The agent ran out of time." },
    };
    await expect(
      runAction("exa.run_agent", { query: "Find" }, [{ body: { id: runId } }, { body: failed }]),
    ).rejects.toThrow(`Exa could not finish the agent run ${runId}: The agent ran out of time.`);
    const { output } = await runAction("exa.get_agent_run", { runId }, [{ body: failed }]);
    expect(output).toMatchObject({
      status: "failed",
      finished: true,
      error: "The agent ran out of time.",
    });
    await expect(
      runAction("exa.get_agent_run", { runId, wait: "yes" }, [{ body: failed }]),
    ).rejects.toThrow("The agent ran out of time.");
  });

  test("run agent checks its input", async () => {
    const agent = nodeOf("exa.run_agent")!;
    expect(agent.validate({})).toBe("Enter instructions for the agent.");
    expect(agent.config.parse({ query: "x" })).toMatchObject({ wait: "yes", waitSeconds: 300 });
    expect(() => agent.config.parse({ query: "x", effort: "ultra" })).toThrow();
    await expect(runAction("exa.run_agent", { query: "x", records: "[1]" })).rejects.toThrow(
      "Records to work on must be a JSON list of objects",
    );
    await expect(runAction("exa.run_agent", { query: "x", records: "[{" })).rejects.toThrow(
      "Records to work on is not valid JSON",
    );
    await expect(runAction("exa.run_agent", { query: "x", maxCostDollars: "0.5" })).rejects.toThrow(
      "Spend at most must be a number from 1 to 100",
    );
    await expect(runAction("exa.run_agent", { query: "x" }, [{ body: {} }])).rejects.toThrow(
      "Exa did not return the ID of the agent run.",
    );
  });

  test("agent errors use Exa's agent error shape", async () => {
    const agentError = (status: number, code: string, message: string) => ({
      status,
      body: { error: { type: "INVALID_REQUEST", code, message } },
    });
    await expect(
      runAction("exa.run_agent", { query: "x" }, [
        agentError(400, "INVALID_OUTPUT_SCHEMA", "Schema has no type"),
      ]),
    ).rejects.toThrow("Exa rejected the request: Schema has no type (status 400).");
    await expect(
      runAction("exa.run_agent", { query: "x" }, [
        agentError(429, "CONCURRENCY_LIMIT_REACHED", "Too many runs"),
      ]),
    ).rejects.toThrow("too many run at once");
    await expect(
      runAction("exa.get_agent_run", { runId }, [
        agentError(404, "RUN_NOT_FOUND", "Run not found."),
      ]),
    ).rejects.toThrow("Exa could not find that agent run. Run not found.");
    await expect(runAction("exa.get_agent_run", { runId: "  " })).rejects.toThrow(
      "Enter a run ID.",
    );
    const odd = await runAction("exa.get_agent_run", { runId: "a/b?c" }, [
      { body: { id: "a/b?c", status: "completed" } },
    ]);
    expect(odd.requests[0]?.url).toBe("https://api.exa.ai/agent/runs/a%2Fb%3Fc");
  });

  test("get agent run reads once by default", async () => {
    const { output, requests } = await runAction("exa.get_agent_run", { runId }, [
      { body: { id: runId, status: "running" } },
    ]);
    expect(requests).toEqual([
      { url: runUrl, headers: auth, timeoutMs: 30_000, failOnErrorStatus: false },
    ]);
    expect(output).toMatchObject({ id: runId, status: "running", finished: false });
    expect(nodeOf("exa.get_agent_run")!.validate({})).toBe("Enter a run ID.");
  });

  test("readAgentRun polls from queued through running to completed", async () => {
    const fake = fakeHttp([
      { body: { id: runId, status: "queued" } },
      { body: { id: runId, status: "running" } },
      { body: completedRun },
    ]);
    const run = await readAgentRun({
      http: fake.http,
      values: key,
      id: runId,
      waitMs: 5000,
      pollMs: [1],
    });
    expect(fake.requests).toHaveLength(3);
    expect(fake.requests.every((request) => request.url === runUrl)).toBe(true);
    expect(run.status).toBe("completed");
  });

  test("readAgentRun gives up when the wait is over", async () => {
    const slow = fakeHttp(Array.from({ length: 50 }, () => ({ body: { status: "running" } })));
    const run = await readAgentRun({
      http: slow.http,
      values: key,
      id: runId,
      waitMs: 20,
      pollMs: [5],
    });
    expect(run.status).toBe("running");
    expect(slow.requests.length).toBeGreaterThan(1);
    expect(slow.requests.length).toBeLessThan(50);
  });

  test("cancel agent run posts to the cancel endpoint", async () => {
    const { output, requests } = await runAction("exa.cancel_agent_run", { runId }, [
      {
        body: {
          id: runId,
          status: "cancelled",
          stopReason: "cancelled",
          costDollars: { total: 0.02 },
        },
      },
    ]);
    expect(requests).toEqual([
      {
        method: "POST",
        url: `${runUrl}/cancel`,
        headers: auth,
        timeoutMs: 60_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toMatchObject({
      id: runId,
      status: "cancelled",
      finished: true,
      stopReason: "cancelled",
      costDollars: 0.02,
    });
    await expect(
      runAction("exa.cancel_agent_run", { runId }, [{ status: 404, body: {} }]),
    ).rejects.toThrow("Exa could not find that agent run.");
  });
});

describe("exa websets", () => {
  test("a company item is flattened with its enrichments by title", () => {
    expect(websetItemOf(companyItem, enrichments)).toEqual({
      id: "witem_company",
      type: "company",
      url: "https://acme.example",
      name: "Acme",
      description: "Acme builds workflow tools.",
      content: "Acme home page",
      properties: { name: "Acme", location: "Berlin", employees: 42 },
      enrichments: {
        "CEO email": "ada@acme.example",
        "Number of employees": 1200,
        Stage: null,
      },
      enrichmentList: [
        {
          id: "wenrich_email",
          title: "CEO email",
          format: "email",
          status: "completed",
          result: ["ada@acme.example", "ceo@acme.example"],
          value: "ada@acme.example",
          reasoning: "Listed on the about page.",
          references: [{ title: "About", snippet: "Ada, CEO", url: "https://acme.example/about" }],
        },
        {
          id: "wenrich_size",
          title: "Number of employees",
          format: "number",
          status: "completed",
          result: ["1,200"],
          value: 1200,
          reasoning: null,
          references: [],
        },
        {
          id: "wenrich_stage",
          title: "Stage",
          format: "options",
          status: "pending",
          result: null,
          value: null,
          reasoning: null,
          references: [],
        },
      ],
      criteria: [
        { criterion: "Is in Europe", satisfied: "yes", reasoning: "Berlin." },
        { criterion: "Raised a Series A", satisfied: "unclear", reasoning: null },
      ],
      matched: true,
      createdAt: "2026-12-01T10:02:00.000Z",
    });
  });

  test("a person item is flattened and an unmet criterion is not matched", () => {
    expect(websetItemOf(personItem)).toEqual({
      id: "witem_person",
      type: "person",
      url: "https://linkedin.com/in/ada",
      name: "Ada Lovelace",
      description: "CEO of Acme.",
      content: null,
      properties: { name: "Ada Lovelace", position: "CEO", company: { name: "Acme" } },
      enrichments: {},
      enrichmentList: [],
      criteria: [{ criterion: "Is a founder", satisfied: "no", reasoning: "Hired later." }],
      matched: false,
      createdAt: "2026-12-01T10:04:00.000Z",
    });
  });

  test("enrichments without a known title are keyed by id, and odd numbers stay text", () => {
    const item = websetItemOf({
      id: "witem_article",
      properties: {
        type: "research_paper",
        url: "https://arxiv.org/abs/1",
        researchPaper: { title: "Attention" },
      },
      enrichments: [
        { enrichmentId: "wenrich_a", format: "number", status: "completed", result: ["about 5"] },
        { enrichmentId: "wenrich_b", format: "text", status: "completed", result: ["x", 3] },
      ],
    });
    expect(item.name).toBe("Attention");
    expect(item.enrichments).toEqual({ wenrich_a: "about 5", wenrich_b: "x" });
    expect(item.enrichmentList[1]?.result).toEqual(["x"]);
    expect(websetItemOf(null).id).toBe("");
  });

  test("create webset sends the search, criteria and enrichments and returns right away", async () => {
    const { output, requests } = await runAction(
      "exa.create_webset",
      {
        query: " AI startups in Europe ",
        count: "25",
        entity: "custom",
        customEntity: "Open source repositories",
        criteria: "Is in Europe\nRaised a Series A",
        enrichments:
          "email: Work email of the CEO\nNUMBER: Employees\nWhat it sells\nNote: about funding",
        title: "AI startups",
        externalId: "crm-1",
      },
      [{ status: 201, body: websetReply("pending") }],
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://api.exa.ai/websets/v0/websets",
        headers: auth,
        json: {
          search: {
            query: "AI startups in Europe",
            count: 25,
            entity: { type: "custom", description: "Open source repositories" },
            criteria: [{ description: "Is in Europe" }, { description: "Raised a Series A" }],
          },
          enrichments: [
            { description: "Work email of the CEO", format: "email" },
            { description: "Employees", format: "number" },
            { description: "What it sells" },
            { description: "Note: about funding" },
          ],
          title: "AI startups",
          externalId: "crm-1",
        },
        timeoutMs: 60_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toEqual({
      id: websetId,
      status: "pending",
      finished: false,
      title: "AI startups",
      externalId: "crm-1",
      metadata: {},
      dashboardUrl: `https://websets.exa.ai/${websetId}`,
      searches: [
        {
          id: "wsearch_1",
          status: "running",
          query: "AI startups",
          entityType: null,
          criteria: [],
          count: 10,
          found: 2,
          analyzed: 30,
          completion: 20,
          canceledReason: null,
          createdAt: null,
          updatedAt: null,
        },
      ],
      enrichments: [
        {
          id: "wenrich_email",
          status: "completed",
          title: "CEO email",
          description: "Work email of the CEO",
          format: "email",
        },
        {
          id: "wenrich_size",
          status: "completed",
          title: null,
          description: "Number of employees",
          format: "number",
        },
        {
          id: "wenrich_stage",
          status: "pending",
          title: "Stage",
          description: null,
          format: "options",
        },
      ],
      count: 0,
      items: [],
      createdAt: "2026-12-01T10:00:00.000Z",
      updatedAt: "2026-12-01T10:05:00.000Z",
    });
  });

  test("create webset defaults leave out what was not given", async () => {
    const { requests } = await runAction("exa.create_webset", { query: "AI startups" }, [
      { body: websetReply("pending") },
    ]);
    expect(requests[0]?.json).toEqual({ search: { query: "AI startups", count: 10 } });
    const person = await runAction("exa.create_webset", { query: "CTOs", entity: "person" }, [
      { body: websetReply("pending") },
    ]);
    expect(person.requests[0]?.json).toMatchObject({ search: { entity: { type: "person" } } });
  });

  test("create webset explains a duplicate external ID", async () => {
    await expect(
      runAction("exa.create_webset", { query: "AI startups", externalId: "crm-1" }, [
        { status: 409, body: { error: "Conflict" } },
      ]),
    ).rejects.toThrow(
      "A webset with the external ID crm-1 already exists in Exa. Use another external ID, or read that webset with Get Webset.",
    );
  });

  test("create webset checks its input", async () => {
    const create = nodeOf("exa.create_webset")!;
    expect(create.validate({})).toBe("Enter what to find.");
    expect(create.validate({ query: "x", entity: "custom" })).toBe(
      "Describe the kind of result to find.",
    );
    expect(create.validate({ query: "x", criteria: "a\nb\nc\nd\ne\nf" })).toBe(
      "Enter at most 5 criteria.",
    );
    expect(create.config.parse({ query: "x" })).toMatchObject({ wait: "no", waitSeconds: 300 });
    await expect(runAction("exa.create_webset", { query: "x", count: "0" })).rejects.toThrow(
      "How many must be a whole number from 1 to 10000",
    );
    await expect(
      runAction("exa.create_webset", { query: "x", entity: "custom", customEntity: "a" }),
    ).rejects.toThrow("from 2 to 200 characters");
  });

  test("create webset waits until the webset is idle and reads its items", async () => {
    const { output, requests } = await runAction(
      "exa.create_webset",
      { query: "AI startups", wait: "yes" },
      [
        { body: websetReply("pending") },
        { body: websetReply("idle") },
        { body: websetReply("idle", { items: [companyItem, personItem] }) },
      ],
    );
    expect(requests.map((request) => request.url)).toEqual([
      "https://api.exa.ai/websets/v0/websets",
      websetUrl,
      `${websetUrl}?expand=items`,
    ]);
    expect(output).toMatchObject({ status: "idle", finished: true, count: 2 });
    expect((output.items as JsonValue[])[0]).toEqual(websetItemOf(companyItem, enrichments));
  });

  test("readWebset polls while running and stops on idle or paused", async () => {
    const done = fakeHttp([
      { body: websetReply("pending") },
      { body: websetReply("running") },
      { body: websetReply("idle") },
    ]);
    const idle = await readWebset({
      http: done.http,
      values: key,
      id: websetId,
      waitMs: 5000,
      pollMs: [1],
      items: false,
    });
    expect(done.requests).toHaveLength(3);
    expect(idle.status).toBe("idle");
    const paused = fakeHttp([{ body: websetReply("running") }, { body: websetReply("paused") }]);
    const stopped = await readWebset({
      http: paused.http,
      values: key,
      id: websetId,
      waitMs: 5000,
      pollMs: [1],
      items: false,
    });
    expect(paused.requests).toHaveLength(2);
    expect(stopped.status).toBe("paused");
    const slow = fakeHttp(Array.from({ length: 50 }, () => ({ body: websetReply("running") })));
    const running = await readWebset({
      http: slow.http,
      values: key,
      id: websetId,
      waitMs: 20,
      pollMs: [5],
      items: true,
    });
    expect(running.status).toBe("running");
    expect(slow.requests.at(-1)?.url).toBe(`${websetUrl}?expand=items`);
    expect(slow.requests.length).toBeLessThan(50);
  });

  test("get webset reads once with its items, by id or external id", async () => {
    const { output, requests } = await runAction("exa.get_webset", { websetId: "crm-1" }, [
      { body: websetReply("running", { items: [personItem] }) },
    ]);
    expect(requests).toEqual([
      {
        url: "https://api.exa.ai/websets/v0/websets/crm-1?expand=items",
        headers: auth,
        timeoutMs: 30_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toMatchObject({ status: "running", finished: false, count: 1 });
    const bare = await runAction("exa.get_webset", { websetId, includeItems: "no" }, [
      { body: websetReply("idle", { items: [personItem] }) },
    ]);
    expect(bare.requests[0]?.url).toBe(websetUrl);
    await expect(
      runAction("exa.get_webset", { websetId }, [{ status: 404, body: { error: "Not found" } }]),
    ).rejects.toThrow("Exa could not find that webset. Not found");
    expect(nodeOf("exa.get_webset")!.validate({})).toBe("Enter a webset ID.");
  });

  test("list webset items follows cursors up to the most items", async () => {
    const page = (count: number, start: number, next: string | null) => ({
      body: {
        data: Array.from({ length: count }, (_, index) => ({
          ...companyItem,
          id: `witem_${start + index}`,
        })),
        hasMore: next !== null,
        nextCursor: next,
      },
    });
    const { output, requests } = await runAction(
      "exa.list_webset_items",
      { websetId, maxItems: "250", cursor: "start" },
      [
        { body: websetReply("idle") },
        page(100, 0, "c1"),
        page(100, 100, "c2"),
        page(50, 200, "c3"),
      ],
    );
    expect(requests.map((request) => request.url)).toEqual([
      websetUrl,
      `${websetUrl}/items?limit=100&cursor=start`,
      `${websetUrl}/items?limit=100&cursor=c1`,
      `${websetUrl}/items?limit=50&cursor=c2`,
    ]);
    expect(output.count).toBe(250);
    expect(output.hasMore).toBe(true);
    expect(output.nextCursor).toBe("c3");
    const items = output.items as { id: string; enrichments: JsonValue }[];
    expect(items[249]?.id).toBe("witem_249");
    expect(items[0]?.enrichments).toEqual({
      "CEO email": "ada@acme.example",
      "Number of employees": 1200,
      Stage: null,
    });
  });

  test("list webset items stops when there are no more", async () => {
    const { output, requests } = await runAction("exa.list_webset_items", { websetId }, [
      { body: { id: websetId } },
      { body: { data: [personItem], hasMore: false, nextCursor: null } },
    ]);
    expect(requests[1]?.url).toBe(`${websetUrl}/items?limit=100`);
    expect(output).toEqual({
      count: 1,
      items: [websetItemOf(personItem)],
      hasMore: false,
      nextCursor: null,
    });
    await expect(
      runAction("exa.list_webset_items", { websetId, maxItems: "1001" }),
    ).rejects.toThrow("Most items must be a whole number from 1 to 1000");
  });

  test("add webset enrichment sends the format and options", async () => {
    const { output, requests } = await runAction(
      "exa.add_webset_enrichment",
      {
        websetId,
        description: " Funding stage ",
        format: "options",
        options: "Seed\nSeries A\n\nSeries B",
      },
      [
        {
          body: {
            id: "wenrich_stage",
            object: "webset_enrichment",
            status: "pending",
            websetId,
            title: "Funding stage",
            description: "Funding stage",
            format: "options",
            options: [{ label: "Seed" }, { label: "Series A" }, { label: "Series B" }],
            createdAt: "2026-12-01T10:00:00.000Z",
          },
        },
      ],
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: `${websetUrl}/enrichments`,
        headers: auth,
        json: {
          description: "Funding stage",
          format: "options",
          options: [{ label: "Seed" }, { label: "Series A" }, { label: "Series B" }],
        },
        timeoutMs: 60_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toEqual({
      id: "wenrich_stage",
      status: "pending",
      websetId,
      title: "Funding stage",
      description: "Funding stage",
      format: "options",
      options: ["Seed", "Series A", "Series B"],
      createdAt: "2026-12-01T10:00:00.000Z",
    });
    const auto = await runAction(
      "exa.add_webset_enrichment",
      { websetId, description: "CEO name", options: "ignored" },
      [{ body: { id: "wenrich_ceo", options: null } }],
    );
    expect(auto.requests[0]?.json).toEqual({ description: "CEO name" });
    expect(auto.output.options).toEqual([]);
    const enrichment = nodeOf("exa.add_webset_enrichment")!;
    expect(enrichment.validate({ websetId })).toBe("Describe what to fill in.");
    expect(enrichment.validate({ websetId, description: "x", format: "options" })).toBe(
      "Enter the options to pick from, one per line.",
    );
  });

  test("cancel webset posts to the cancel endpoint and returns the webset without items", async () => {
    const { output, requests } = await runAction("exa.cancel_webset", { websetId }, [
      { body: websetReply("idle", { items: [personItem] }) },
    ]);
    expect(requests).toEqual([
      {
        method: "POST",
        url: `${websetUrl}/cancel`,
        headers: auth,
        timeoutMs: 60_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toMatchObject({ id: websetId, status: "idle", finished: true });
    expect("items" in output).toBe(false);
  });

  test("delete webset deletes it", async () => {
    const { output, requests } = await runAction("exa.delete_webset", { websetId }, [
      { body: websetReply("idle") },
    ]);
    expect(requests).toEqual([
      {
        method: "DELETE",
        url: websetUrl,
        headers: auth,
        timeoutMs: 60_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toEqual({
      id: websetId,
      deleted: true,
      title: "AI startups",
      externalId: "crm-1",
    });
    await expect(
      runAction("exa.delete_webset", { websetId }, [{ status: 404, body: {} }]),
    ).rejects.toThrow("Exa could not find that webset.");
  });
});

function helpOf(type: string, name: string) {
  const field = nodeOf(type)?.fields.find((item) => item.name === name);
  return field && "help" in field ? (field.help ?? "") : "";
}

describe("exa input and shared rules", () => {
  test("a schema that is not an object is refused, and type is always object", async () => {
    await expect(
      runAction("exa.search", {
        query: "exa",
        answerFrom: "data",
        outputSchema: '{ "type": "array", "items": { "type": "string" } }',
      }),
    ).rejects.toThrow('its "type" must be "object" or left out, not "array"');
    const { requests } = await runAction(
      "exa.search",
      {
        query: "exa",
        answerFrom: "data",
        outputSchema: '{ "properties": { "a": { "type": "string" } }, "type": "object" }',
      },
      [{}],
    );
    expect(requests[0]?.json).toMatchObject({
      outputSchema: { type: "object", properties: { a: { type: "string" } } },
    });
  });

  test("URL lists keep commas inside a URL, and domain lists still split on commas", async () => {
    const { requests } = await runAction(
      "exa.get_contents",
      { urls: "https://shop.example/p?ids=1,2, shop.example/q\nshop.example/r,s" },
      [{ body: { results: [], statuses: [] } }],
    );
    expect(requests[0]?.json).toMatchObject({
      urls: [
        "https://shop.example/p?ids=1,2",
        "https://shop.example/q",
        "https://shop.example/r,s",
      ],
    });
    expect(helpOf("exa.get_contents", "urls")).toContain("a comma and a space");
    const search = await runAction("exa.search", { query: "exa", includeDomains: "a.com,b.com" }, [
      {},
    ]);
    expect(search.requests[0]?.json).toMatchObject({ includeDomains: ["a.com", "b.com"] });
  });

  test("number fields given a list or an object fail with a clear message", async () => {
    await expect(runAction("exa.search", { query: "exa", numResults: [5] })).rejects.toThrow(
      "Most results must be a whole number from 1 to 100.",
    );
    await expect(
      runAction("exa.search", { query: "exa", numResults: { value: 5 } }),
    ).rejects.toThrow("Most results must be a whole number from 1 to 100.");
    await expect(
      runAction("exa.get_contents", { urls: "a.com", maxCharacters: [100] }),
    ).rejects.toThrow("Most characters must be a whole number from 1 to 5000000.");
  });

  test("callExa tolerates a missing resource when asked and keeps the status on errors", async () => {
    const missing = fakeHttp([{ status: 404, body: { error: "Not found" } }]);
    expect(
      await callExa({
        http: missing.http,
        values: key,
        allowMissing: true,
        request: { method: "DELETE", url: "https://api.exa.ai/monitors/mon_1" },
      }),
    ).toEqual({});
    const refused = fakeHttp([{ status: 401, body: { error: "Invalid API key" } }]);
    const error = await callExa({
      http: refused.http,
      values: key,
      allowMissing: true,
      request: { url: "https://api.exa.ai/monitors" },
    }).catch((caught: unknown) => caught);
    expect(statusOf(error)).toBe(401);
    expect(String(error)).toContain("did not accept the API key");
    const explained = fakeHttp([{ status: 400, body: { error: "Nope" } }]);
    await expect(
      callExa({
        http: explained.http,
        values: key,
        explain: (status, body) => `Custom ${status} ${JSON.stringify(body)}`,
        request: { url: "https://api.exa.ai/monitors" },
      }),
    ).rejects.toThrow('Custom 400 {"error":"Nope"}');
  });

  test("webset IDs are only checked for being blank and are encoded in the path", async () => {
    const { requests } = await runAction("exa.cancel_webset", { websetId: "web set/1" }, [
      { body: websetReply("idle") },
    ]);
    expect(requests[0]?.url).toBe("https://api.exa.ai/websets/v0/websets/web%20set%2F1/cancel");
    await expect(runAction("exa.delete_webset", { websetId: " " })).rejects.toThrow(
      "Enter a webset ID.",
    );
  });

  test("list webset items reads the items by the ID of the webset it found", async () => {
    const { requests } = await runAction("exa.list_webset_items", { websetId: "crm-1" }, [
      { body: websetReply("idle") },
      { body: { data: [], hasMore: false, nextCursor: null } },
    ]);
    expect(requests.map((request) => request.url)).toEqual([
      "https://api.exa.ai/websets/v0/websets/crm-1",
      `${websetUrl}/items?limit=100`,
    ]);
  });

  test("the webset ID help says where the external ID works", () => {
    for (const type of ["exa.get_webset", "exa.list_webset_items"]) {
      expect(helpOf(type, "websetId")).toContain("or the external ID");
    }
    for (const type of ["exa.add_webset_enrichment", "exa.cancel_webset", "exa.delete_webset"]) {
      expect(helpOf(type, "websetId")).toContain("The external ID does not work here.");
    }
  });

  test("field help and node keys say what the fields really do", () => {
    expect(helpOf("exa.search", "maxCharacters")).toContain("passages or the text");
    expect(helpOf("exa.get_contents", "subpages")).toContain(
      "keep this times the number of URLs within 100",
    );
    expect(helpOf("exa.create_webset", "enrichments")).toContain(
      "any other line, such as Note: the founder, is used whole as the description",
    );
    expect(nodeOf("exa.cancel_agent_run")?.keyPrefix).toBe("cancel_run");
    expect(nodeOf("exa.cancel_webset")?.keyPrefix).toBe("cancel_webset");
    const search = nodeOf("exa.search")!;
    const monitor = nodeOf("exa.search_monitor")!;
    const optionsOf = (node: typeof search, name: string) => {
      const field = node.fields.find((item) => item.name === name);
      return field && "options" in field ? field.options : [];
    };
    expect(optionsOf(search, "contents")).toEqual(optionsOf(monitor, "contents"));
    expect(optionsOf(search, "answerFrom").slice(1)).toEqual(optionsOf(monitor, "answerFrom"));
    const labelOf = (node: typeof search, name: string) =>
      node.fields.find((item) => item.name === name)?.label;
    expect(labelOf(search, "answerFrom")).toBe(labelOf(monitor, "answerFrom"));
  });

  test("pollUntil retries passing errors but not lasting ones", async () => {
    let reads = 0;
    const done = await pollUntil({
      read: async () => {
        reads++;
        if (reads === 1) throw Object.assign(new Error("bad gateway"), { status: 502 });
        if (reads === 2) throw new Error("socket hang up");
        return "completed";
      },
      isRunning: (status) => status === "running",
      waitMs: 1000,
      pollMs: [1],
    });
    expect(done).toBe("completed");
    let refused = 0;
    await expect(
      pollUntil({
        read: async () => {
          refused++;
          throw Object.assign(new Error("refused"), { status: 401 });
        },
        isRunning: () => true,
        waitMs: 1000,
        pollMs: [1],
      }),
    ).rejects.toThrow("refused");
    expect(refused).toBe(1);
  });

  test("a failed wait names the job that was started", async () => {
    await expect(
      runAction("exa.run_agent", { query: "q", wait: "yes" }, [
        { body: { id: "run_1", status: "queued" } },
        { status: 401 },
      ]),
    ).rejects.toThrow("The agent run run_1 was started");
    await expect(
      runAction("exa.create_webset", { query: "q", wait: "yes" }, [
        { body: { id: "webset_1", status: "running" } },
        { status: 401 },
      ]),
    ).rejects.toThrow("The webset webset_1 was created");
  });

  test("a blank wait falls back to the default", () => {
    expect(nodeOf("exa.run_agent")!.config.parse({ waitSeconds: "" }).waitSeconds).toBe(300);
  });
});
