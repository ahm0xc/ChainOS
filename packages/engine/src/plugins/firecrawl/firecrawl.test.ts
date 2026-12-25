import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { readCrawl } from "./api.ts";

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

const key = { apiKey: "fc-test-123" };
const auth = { Authorization: "Bearer fc-test-123" };
const crawlId = "4f1c9d2e-7a3b-4c5d-9e8f-0a1b2c3d4e5f";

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

const scraped = {
  success: true,
  data: {
    markdown: "# Pricing",
    links: ["https://example.com/a", 7],
    metadata: {
      title: "Pricing",
      language: "en",
      sourceURL: "https://example.com/pricing",
      url: "https://example.com/pricing/",
      statusCode: 200,
      ogImage: "https://example.com/og.png",
    },
  },
};

describe("firecrawl plugin", () => {
  test("is registered with raised http limits and an api key install", () => {
    const plugin = plugins.find((item) => item.id === "firecrawl");
    expect(plugin?.hosts).toEqual(["api.firecrawl.dev"]);
    expect(plugin?.http.maxTimeoutMs).toBe(310_000);
    expect(installOf("firecrawl", "api_key")?.fields.map((field) => field.name)).toEqual([
      "apiKey",
    ]);
  });

  test("the install test reports the credits left", async () => {
    const fake = fakeHttp([{ body: { success: true, data: { remainingCredits: 48250 } } }]);
    const message = await installOf("firecrawl", "api_key")?.test?.({
      values: key,
      http: fake.http,
      net: noNet,
    });
    expect(message).toBe("Connected to Firecrawl. 48,250 credits left.");
    expect(fake.requests[0]?.url).toBe("https://api.firecrawl.dev/v2/team/credit-usage");
  });

  test("scrape sends the key, formats and page options", async () => {
    const { output, requests } = await runAction(
      "firecrawl.scrape",
      {
        url: " example.com/pricing ",
        formats: "Markdown, links",
        onlyMainContent: "no",
        includeTags: "article, .post",
        waitFor: "1500",
        mobile: "yes",
        maxAgeSeconds: "0",
        country: "de",
        proxy: "enhanced",
        timeoutSeconds: 90,
      },
      [{ body: scraped }],
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://api.firecrawl.dev/v2/scrape",
        headers: auth,
        json: {
          url: "https://example.com/pricing",
          formats: [{ type: "markdown" }, { type: "links" }],
          onlyMainContent: false,
          includeTags: ["article", ".post"],
          waitFor: 1500,
          mobile: true,
          maxAge: 0,
          location: { country: "DE" },
          proxy: "enhanced",
          timeout: 90_000,
        },
        timeoutMs: 100_000,
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toEqual({
      url: "https://example.com/pricing/",
      markdown: "# Pricing",
      summary: null,
      html: null,
      rawHtml: null,
      links: ["https://example.com/a"],
      images: [],
      screenshot: null,
      metadata: {
        title: "Pricing",
        description: null,
        language: "en",
        sourceUrl: "https://example.com/pricing",
        url: "https://example.com/pricing/",
        statusCode: 200,
        ogImage: "https://example.com/og.png",
      },
      warning: null,
    });
  });

  test("scrape defaults to markdown and leaves defaults out of the request", async () => {
    const { requests } = await runAction("firecrawl.scrape", { url: "https://example.com" }, [
      { body: scraped },
    ]);
    expect(requests[0]?.json).toEqual({
      url: "https://example.com",
      formats: [{ type: "markdown" }],
      timeout: 60_000,
    });
  });

  test("scrape checks its input and explains errors", async () => {
    const config = { url: "https://example.com" };
    await expect(runAction("firecrawl.scrape", {})).rejects.toThrow("Enter a URL");
    await expect(runAction("firecrawl.scrape", { ...config, formats: "pdf" })).rejects.toThrow(
      "pdf is not a format",
    );
    await expect(runAction("firecrawl.scrape", { ...config, country: "Germany" })).rejects.toThrow(
      "not a country code",
    );
    await expect(runAction("firecrawl.scrape", { ...config, waitFor: "-1" })).rejects.toThrow(
      "Wait before reading must be a whole number",
    );
    await expect(runAction("firecrawl.scrape", config, [], {})).rejects.toThrow("no API key");
    await expect(runAction("firecrawl.scrape", config, [{ status: 401 }])).rejects.toThrow(
      "did not accept the API key",
    );
    await expect(runAction("firecrawl.scrape", config, [{ status: 402 }])).rejects.toThrow(
      "does not have enough credits",
    );
    await expect(runAction("firecrawl.scrape", config, [{ status: 408 }])).rejects.toThrow(
      "ran out of time",
    );
    await expect(runAction("firecrawl.scrape", config, [{ status: 429 }])).rejects.toThrow(
      "rate limiting",
    );
    await expect(
      runAction("firecrawl.scrape", config, [
        {
          status: 400,
          body: {
            success: false,
            error: "Bad Request",
            details: [{ path: ["url"], message: "Invalid URL" }],
          },
        },
      ]),
    ).rejects.toThrow("Firecrawl rejected the request: Bad Request: url: Invalid URL (status 400)");
    await expect(
      runAction("firecrawl.scrape", config, [
        { body: { success: false, error: "This site is not supported" } },
      ]),
    ).rejects.toThrow("This site is not supported");
  });

  test("a short rate limit is waited out once", async () => {
    const { requests, output } = await runAction("firecrawl.get_credit_usage", {}, [
      { status: 429, headers: { "retry-after": "0" } },
      { body: { success: true, data: { remainingCredits: 5, planCredits: 500 } } },
    ]);
    expect(requests).toHaveLength(2);
    expect(output).toEqual({
      remainingCredits: 5,
      planCredits: 500,
      billingPeriodStart: null,
      billingPeriodEnd: null,
    });
  });

  test("extract asks for the json format with the prompt and schema", async () => {
    const schema = { type: "object", properties: { price: { type: "number" } } };
    const { output, requests } = await runAction(
      "firecrawl.extract",
      {
        url: "https://example.com/pricing",
        prompt: " Get the price ",
        schema: JSON.stringify(schema),
      },
      [{ body: { success: true, data: { json: { price: 29 }, metadata: scraped.data.metadata } } }],
    );
    expect(requests[0]?.json).toEqual({
      url: "https://example.com/pricing",
      formats: [{ type: "json", prompt: "Get the price", schema }],
      timeout: 60_000,
    });
    expect(output.data).toEqual({ price: 29 });
    expect(output.url).toBe("https://example.com/pricing/");
  });

  test("extract checks its input", async () => {
    const config = { url: "https://example.com" };
    await expect(runAction("firecrawl.extract", config)).rejects.toThrow(
      "Enter a prompt or a schema",
    );
    await expect(runAction("firecrawl.extract", { ...config, schema: "{" })).rejects.toThrow(
      "not valid JSON",
    );
    await expect(runAction("firecrawl.extract", { ...config, schema: "[]" })).rejects.toThrow(
      "must be a JSON Schema object",
    );
    await expect(
      runAction("firecrawl.extract", { ...config, prompt: "x" }, [
        { body: { success: true, data: {} } },
      ]),
    ).rejects.toThrow("did not return any data");
    expect(nodeOf("firecrawl.extract")?.validate({ url: "a" })).toBe("Enter a prompt or a schema.");
  });

  test("search sends its filters and shapes each kind of result", async () => {
    const { output, requests } = await runAction(
      "firecrawl.search",
      {
        query: "workflow tools",
        limit: "3",
        sources: "web, news, images",
        timeRange: "week",
        location: "Berlin, Germany",
        country: "de",
        includeDomains: "github.com, example.com",
        scrapeResults: "yes",
      },
      [
        {
          body: {
            success: true,
            creditsUsed: 5,
            data: {
              web: [
                {
                  url: "https://github.com/a",
                  title: "A",
                  description: "About A",
                  position: 1,
                  markdown: "# A",
                },
              ],
              news: [
                { url: "https://example.com/n", title: "N", snippet: "S", date: "2 days ago" },
              ],
              images: [
                {
                  url: "https://example.com/g",
                  title: "G",
                  imageUrl: "https://example.com/g.png",
                  imageWidth: 10,
                  imageHeight: 20,
                  position: 1,
                },
              ],
            },
          },
        },
      ],
    );
    expect(requests[0]?.url).toBe("https://api.firecrawl.dev/v2/search");
    expect(requests[0]?.json).toEqual({
      query: "workflow tools",
      limit: 3,
      sources: [{ type: "web" }, { type: "news" }, { type: "images" }],
      tbs: "qdr:w",
      location: "Berlin, Germany",
      country: "DE",
      includeDomains: ["github.com", "example.com"],
      scrapeOptions: { formats: [{ type: "markdown" }] },
      timeout: 60_000,
    });
    expect(output).toEqual({
      count: 3,
      creditsUsed: 5,
      warning: null,
      web: [
        {
          url: "https://github.com/a",
          title: "A",
          description: "About A",
          position: 1,
          markdown: "# A",
        },
      ],
      news: [
        {
          url: "https://example.com/n",
          title: "N",
          snippet: "S",
          date: "2 days ago",
          position: null,
        },
      ],
      images: [
        {
          url: "https://example.com/g",
          title: "G",
          imageUrl: "https://example.com/g.png",
          imageWidth: 10,
          imageHeight: 20,
          position: 1,
        },
      ],
    });
  });

  test("search checks its input", async () => {
    await expect(runAction("firecrawl.search", {})).rejects.toThrow("Enter what to search for");
    await expect(runAction("firecrawl.search", { query: "a", limit: "500" })).rejects.toThrow(
      "Most results must be a whole number from 1 to 100",
    );
    await expect(runAction("firecrawl.search", { query: "a", sources: "videos" })).rejects.toThrow(
      "videos is not a source",
    );
    await expect(runAction("firecrawl.search", { query: "a".repeat(501) })).rejects.toThrow(
      "at most 500 characters",
    );
    await expect(
      runAction("firecrawl.search", {
        query: "a",
        includeDomains: "a.com",
        excludeDomains: "b.com",
      }),
    ).rejects.toThrow("not both");
  });

  test("map lists the links of a site", async () => {
    const { output, requests } = await runAction(
      "firecrawl.map",
      { url: "example.com", search: "pricing", limit: "20", includeSubdomains: "no" },
      [
        {
          body: {
            success: true,
            links: [
              { url: "https://example.com/pricing", title: "Pricing" },
              "https://example.com",
            ],
          },
        },
      ],
    );
    expect(requests[0]?.json).toEqual({
      url: "https://example.com",
      search: "pricing",
      limit: 20,
      sitemap: "include",
      includeSubdomains: false,
      ignoreQueryParameters: true,
    });
    expect(output).toEqual({
      count: 2,
      links: [
        { url: "https://example.com/pricing", title: "Pricing", description: null },
        { url: "https://example.com", title: null, description: null },
      ],
      warning: null,
    });
  });

  test("crawl starts the crawl, waits and collects every page", async () => {
    const page = (url: string) => ({ markdown: `# ${url}`, metadata: { sourceURL: url } });
    const { output, requests } = await runAction(
      "firecrawl.crawl",
      {
        url: "https://example.com/blog",
        limit: "3",
        includePaths: "^/blog/.{1,3}\n^/news/.*",
        maxDiscoveryDepth: "2",
        allowSubdomains: "yes",
        formats: "markdown,html",
      },
      [
        { body: { success: true, id: crawlId } },
        {
          body: {
            status: "completed",
            total: 3,
            completed: 3,
            creditsUsed: 3,
            expiresAt: "2027-01-15T09:30:00.000Z",
            next: `https://api.firecrawl.dev/v2/crawl/${crawlId}?skip=2`,
            data: [page("https://example.com/blog/a"), page("https://example.com/blog/b")],
          },
        },
        { body: { status: "completed", next: null, data: [page("https://example.com/blog/c")] } },
      ],
    );
    expect(requests.map((request) => `${request.method ?? "GET"} ${request.url}`)).toEqual([
      "POST https://api.firecrawl.dev/v2/crawl",
      `GET https://api.firecrawl.dev/v2/crawl/${crawlId}`,
      `GET https://api.firecrawl.dev/v2/crawl/${crawlId}?skip=2`,
    ]);
    expect(requests[0]?.json).toEqual({
      url: "https://example.com/blog",
      limit: 3,
      includePaths: ["^/blog/.{1,3}", "^/news/.*"],
      maxDiscoveryDepth: 2,
      sitemap: "include",
      allowSubdomains: true,
      scrapeOptions: { formats: [{ type: "markdown" }, { type: "html" }] },
    });
    expect(output).toMatchObject({
      id: crawlId,
      status: "completed",
      finished: true,
      total: 3,
      completed: 3,
      creditsUsed: 3,
      expiresAt: "2027-01-15T09:30:00.000Z",
      count: 3,
      hasMore: false,
    });
    expect((output.pages as { url: string }[]).map((item) => item.url)).toEqual([
      "https://example.com/blog/a",
      "https://example.com/blog/b",
      "https://example.com/blog/c",
    ]);
  });

  test("crawl returns the id right away when it does not wait", async () => {
    const { output, requests } = await runAction(
      "firecrawl.crawl",
      { url: "https://example.com", wait: "no" },
      [{ body: { success: true, id: crawlId } }],
    );
    expect(requests).toHaveLength(1);
    expect(output).toMatchObject({
      id: crawlId,
      status: "scraping",
      finished: false,
      count: 0,
      pages: [],
    });
  });

  test("get crawl reports a running crawl without following its next link", async () => {
    const { output, requests } = await runAction("firecrawl.get_crawl", { crawlId }, [
      {
        body: {
          status: "scraping",
          total: 10,
          completed: 1,
          creditsUsed: 1,
          next: `https://api.firecrawl.dev/v2/crawl/${crawlId}?skip=1`,
          data: [{ markdown: "# A", metadata: { sourceURL: "https://example.com/a" } }],
        },
      },
    ]);
    expect(requests).toHaveLength(1);
    expect(output).toMatchObject({
      status: "scraping",
      finished: false,
      total: 10,
      completed: 1,
      count: 1,
      hasMore: false,
    });
  });

  test("get crawl caps the pages and fails on a failed or missing crawl", async () => {
    const data = [{ markdown: "a" }, { markdown: "b" }, { markdown: "c" }];
    const { output } = await runAction("firecrawl.get_crawl", { crawlId, maxPages: "2" }, [
      { body: { status: "completed", total: 3, completed: 3, data } },
    ]);
    expect(output).toMatchObject({ count: 2, hasMore: true });
    await expect(
      runAction("firecrawl.get_crawl", { crawlId }, [{ body: { status: "failed" } }]),
    ).rejects.toThrow("could not finish the crawl");
    await expect(
      runAction("firecrawl.get_crawl", { crawlId }, [
        { status: 404, body: { error: "Not found" } },
      ]),
    ).rejects.toThrow("could not find that crawl");
    await expect(runAction("firecrawl.get_crawl", { crawlId: "a/b" })).rejects.toThrow(
      "not a valid crawl ID",
    );
  });

  test("readCrawl polls until the crawl is over or the wait ends", async () => {
    const done = fakeHttp([
      { body: { status: "scraping" } },
      { body: { status: "scraping" } },
      { body: { status: "completed", total: 1, completed: 1, data: [{ markdown: "a" }] } },
    ]);
    const finished = await readCrawl({
      http: done.http,
      values: key,
      id: crawlId,
      waitMs: 5000,
      maxPages: 10,
      pollMs: [1],
    });
    expect(done.requests).toHaveLength(3);
    expect(finished.status).toBe("completed");
    expect(finished.pages).toHaveLength(1);

    const slow = fakeHttp(Array.from({ length: 50 }, () => ({ body: { status: "scraping" } })));
    const running = await readCrawl({
      http: slow.http,
      values: key,
      id: crawlId,
      waitMs: 20,
      maxPages: 10,
      pollMs: [5],
    });
    expect(running.status).toBe("scraping");
    expect(slow.requests.length).toBeGreaterThan(1);
    expect(slow.requests.length).toBeLessThan(50);
  });

  test("cancel crawl deletes the crawl", async () => {
    const { output, requests } = await runAction("firecrawl.cancel_crawl", { crawlId }, [
      { body: { status: "cancelled" } },
    ]);
    expect(requests[0]).toMatchObject({
      method: "DELETE",
      url: `https://api.firecrawl.dev/v2/crawl/${crawlId}`,
    });
    expect(output).toEqual({ id: crawlId, status: "cancelled" });
  });

  test("get crawl hands back a cursor and reads on from it", async () => {
    const data = [{ markdown: "a" }, { markdown: "b" }];
    const next = `https://api.firecrawl.dev/v2/crawl/${crawlId}?skip=4`;
    const first = await runAction("firecrawl.get_crawl", { crawlId, maxPages: "3" }, [
      { body: { status: "completed", data, next: next.replace("skip=4", "skip=2") } },
      { body: { status: "completed", data, next } },
    ]);
    expect(first.output).toMatchObject({ count: 3, hasMore: true, nextCursor: "3" });
    const rest = await runAction("firecrawl.get_crawl", { crawlId, cursor: "3" }, [
      { body: { status: "completed", data } },
    ]);
    expect(rest.requests[0]?.url).toBe(`https://api.firecrawl.dev/v2/crawl/${crawlId}?skip=3`);
    expect(rest.output).toMatchObject({ count: 2, hasMore: false, nextCursor: null });
  });

  test("pages already read survive a failed follow-up read and a failed crawl", async () => {
    const next = `https://api.firecrawl.dev/v2/crawl/${crawlId}?skip=1`;
    const data = [{ markdown: "a" }];
    const broken = await runAction("firecrawl.get_crawl", { crawlId }, [
      { body: { status: "completed", data, next } },
      { status: 502 },
    ]);
    expect(broken.output).toMatchObject({ count: 1, hasMore: true, nextCursor: "1" });
    const failed = await runAction("firecrawl.get_crawl", { crawlId }, [
      { body: { status: "failed", data } },
    ]);
    expect(failed.output).toMatchObject({ status: "failed", count: 1 });
  });

  test("a waited crawl retries a passing error and names the crawl when it cannot", async () => {
    const config = { url: "example.com" };
    const passing = await runAction("firecrawl.crawl", config, [
      { body: { success: true, id: crawlId } },
      { status: 502 },
      { body: { status: "completed", data: [{ markdown: "a" }] } },
    ]);
    expect(passing.output).toMatchObject({ status: "completed", count: 1 });
    await expect(
      runAction("firecrawl.crawl", config, [
        { body: { success: true, id: crawlId } },
        { status: 401 },
      ]),
    ).rejects.toThrow(`The crawl ${crawlId} was started`);
  });

  test("blank timeouts and waits fall back to the defaults", () => {
    expect(nodeOf("firecrawl.scrape")!.config.parse({ timeoutSeconds: "" }).timeoutSeconds).toBe(
      60,
    );
    expect(nodeOf("firecrawl.crawl")!.config.parse({ waitSeconds: "" }).waitSeconds).toBe(300);
  });
});
