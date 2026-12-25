import { describe, expect, setSystemTime, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";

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

const key = { apiKey: "tf-test" };
const auth = { "X-API-Key": "tf-test" };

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

describe("tinyfish plugin", () => {
  test("is registered with its hosts and an api key install", () => {
    const plugin = plugins.find((item) => item.id === "tinyfish");
    expect(plugin?.hosts).toEqual([
      "agent.tinyfish.ai",
      "api.search.tinyfish.ai",
      "api.fetch.tinyfish.ai",
    ]);
    expect(installOf("tinyfish", "api_key")?.fields.map((field) => field.name)).toEqual(["apiKey"]);
  });

  test("the install test runs a search", async () => {
    const fake = fakeHttp([{ body: { results: [] } }]);
    const message = await installOf("tinyfish", "api_key")?.test?.({
      values: key,
      http: fake.http,
      net: noNet,
    });
    expect(message).toBe("Connected to TinyFish.");
    expect(fake.requests[0]?.headers).toEqual(auth);
  });

  test("run agent sends the goal and options", async () => {
    const { output, requests } = await runAction(
      "tinyfish.run_agent",
      {
        url: "example.com",
        goal: "Get the plans",
        outputSchema: '{ "type": "object" }',
        browserProfile: "stealth",
        maxSteps: "40",
        timeoutSeconds: "120",
        proxyCountry: "de",
        useProfile: "yes",
        profileId: "prof_1",
      },
      [
        { body: { run_id: "r1", error: null } },
        {
          body: {
            run_id: "r1",
            status: "COMPLETED",
            result: { plans: 2 },
            num_of_steps: 4,
            started_at: "a",
            finished_at: "b",
          },
        },
      ],
    );
    expect(requests[0]).toEqual({
      method: "POST",
      url: "https://agent.tinyfish.ai/v1/automation/run-async",
      headers: auth,
      json: {
        url: "https://example.com",
        goal: "Get the plans",
        browser_profile: "stealth",
        api_integration: "chainos",
        agent_config: { mode: "default", max_duration_seconds: 120, max_steps: 40 },
        proxy_config: { enabled: true, country_code: "DE" },
        output_schema: { type: "object" },
        use_profile: true,
        profile_id: "prof_1",
      },
      timeoutMs: 60_000,
      failOnErrorStatus: false,
    });
    expect(requests[1]).toMatchObject({
      url: "https://agent.tinyfish.ai/v1/runs/r1",
      headers: auth,
      query: { screenshots: "none", html: "none" },
    });
    expect(output).toEqual({
      runId: "r1",
      status: "COMPLETED",
      result: { plans: 2 },
      steps: 4,
      startedAt: "a",
      finishedAt: "b",
    });
  });

  test("run agent explains failures", async () => {
    const config = { url: "https://example.com", goal: "Do it" };
    await expect(
      runAction("tinyfish.run_agent", config, [
        { body: { run_id: "r" } },
        {
          body: {
            status: "FAILED",
            run_id: "r",
            error: { message: "Site blocked", category: "AGENT_FAILURE" },
          },
        },
      ]),
    ).rejects.toThrow("The TinyFish agent failed: Site blocked TinyFish run ID: r.");
    await expect(runAction("tinyfish.run_agent", config, [{ status: 401 }])).rejects.toThrow(
      "did not accept the API key",
    );
    await expect(runAction("tinyfish.run_agent", config, [{ status: 402 }])).rejects.toThrow(
      "wallet balance is too low",
    );
    await expect(runAction("tinyfish.run_agent", config, [], {})).rejects.toThrow("no API key");
    await expect(runAction("tinyfish.run_agent", { ...config, maxSteps: "900" })).rejects.toThrow(
      "Most steps must be a whole number",
    );
  });

  test("search sends filters and maps results", async () => {
    const { output, requests } = await runAction(
      "tinyfish.search",
      {
        query: "workflows",
        type: "news",
        location: "us",
        includeDomains: "github.com, arxiv.org",
        recencyMinutes: "60",
        readPages: "yes",
      },
      [
        {
          body: {
            query: "workflows",
            page: 0,
            results: [
              {
                position: 1,
                title: "T",
                url: "https://a.com",
                snippet: "S",
                site_name: "a.com",
                publisher: "P",
                fetch: { text: "# T" },
              },
            ],
          },
        },
      ],
    );
    expect(requests[0]?.url).toBe("https://api.search.tinyfish.ai");
    expect(requests[0]?.query).toEqual({
      query: "workflows",
      domain_type: "news",
      location: "US",
      include_domains: "github.com,arxiv.org",
      recency_minutes: "60",
      fetch: "{}",
    });
    expect(output.count).toBe(1);
    expect((output.results as JsonValue[])[0]).toEqual({
      position: 1,
      title: "T",
      url: "https://a.com",
      snippet: "S",
      siteName: "a.com",
      date: null,
      publisher: "P",
      authors: [],
      year: null,
      content: "# T",
      contentError: null,
    });
    await expect(
      runAction("tinyfish.search", { query: "x", recencyMinutes: "5", afterDate: "2026-01-01" }),
    ).rejects.toThrow("not both");
  });

  test("fetch reads pages and keeps per page errors", async () => {
    const { output, requests } = await runAction(
      "tinyfish.fetch",
      { urls: "example.com\nhttps://b.com", links: "yes" },
      [
        {
          body: {
            results: [
              {
                url: "https://example.com",
                final_url: "https://example.com/",
                text: "# E",
                links: ["x"],
              },
            ],
            errors: [{ url: "https://b.com", error: "page_not_found", status: 404 }],
          },
        },
      ],
    );
    expect(requests[0]?.json).toEqual({
      urls: ["https://example.com", "https://b.com"],
      format: "markdown",
      links: true,
    });
    expect(output).toEqual({
      pages: [
        {
          url: "https://example.com",
          finalUrl: "https://example.com/",
          title: null,
          description: null,
          language: null,
          author: null,
          publishedDate: null,
          text: "# E",
          links: ["x"],
          imageLinks: [],
        },
      ],
      errors: [{ url: "https://b.com", error: "page_not_found", status: 404 }],
    });
    const comma = await runAction("tinyfish.fetch", { urls: "https://x.com/a,b, https://y.com" }, [
      { body: {} },
    ]);
    expect(comma.requests[0]?.json).toEqual({
      urls: ["https://x.com/a,b", "https://y.com"],
      format: "markdown",
    });
    const bare = await runAction("tinyfish.fetch", { urls: "a.com,b.com,https://c.com/x,y" }, [
      { body: {} },
    ]);
    expect(bare.requests[0]?.json).toMatchObject({
      urls: ["https://a.com", "https://b.com", "https://c.com/x,y"],
    });
    const blank = await runAction(
      "tinyfish.run_agent",
      { url: "a.com", goal: "g", timeoutSeconds: "" },
      [{ body: { run_id: "r" } }, { body: { run_id: "r", status: "COMPLETED" } }],
    );
    expect(blank.requests[0]?.json).toMatchObject({
      agent_config: { max_duration_seconds: 300 },
    });
    const many = Array.from({ length: 11 }, (_, index) => `https://a${index}.com`).join("\n");
    await expect(runAction("tinyfish.fetch", { urls: many })).rejects.toThrow("at most 10");
  });

  test("run agent refuses a reply that is not JSON", async () => {
    const config = { url: "https://example.com", goal: "Do it" };
    await expect(
      runAction("tinyfish.run_agent", config, [{ body: "<html>gateway</html>" }]),
    ).rejects.toThrow("not JSON");
    await expect(
      runAction("tinyfish.search", { query: "x" }, [{ body: "<html>gateway</html>" }]),
    ).rejects.toThrow("not JSON");
  });

  test("run agent polls through a passing error until the run ends", async () => {
    const { output, requests } = await runAction(
      "tinyfish.run_agent",
      { url: "a.com", goal: "g" },
      [
        { body: { run_id: "r2" } },
        { status: 502 },
        { body: { run_id: "r2", status: "COMPLETED", result: 1 } },
      ],
    );
    expect(requests).toHaveLength(3);
    expect(output).toMatchObject({ runId: "r2", status: "COMPLETED", result: 1 });
  });

  test("run agent stops waiting before the run timeout and names the run", async () => {
    const started = Date.now();
    const definition = nodeOf("tinyfish.run_agent")!;
    const http = {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        if (input.method === "POST") return { status: 200, headers: {}, body: { run_id: "r3" } };
        setSystemTime(new Date(started + 13 * 60_000 + 1000));
        return { status: 200, headers: {}, body: { run_id: "r3", status: "RUNNING" } };
      },
    };
    try {
      await expect(
        definition.run!({
          config: definition.config.parse({ url: "a.com", goal: "g", timeoutSeconds: "1800" }),
          installed: key,
          http,
        } as never),
      ).rejects.toThrow("still working after 780 seconds, so the node stopped waiting.");
    } finally {
      setSystemTime();
    }
  });
});
