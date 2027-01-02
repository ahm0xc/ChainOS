import { describe, expect, test } from "bun:test";

import "~/lib/runner/test-database";

const { needsApproval } = await import("./tools");
const { systemPrompt } = await import("./prompt");
const { searchWeb, webSearchInstruction, webSearchTool } = await import("./web-search");

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

function fakeFetch(status: number, payload: unknown) {
  const sent: Sent[] = [];
  const request = (async (input: RequestInfo | URL, init?: RequestInit) => {
    sent.push({
      url: String(input),
      headers: init?.headers as Record<string, string>,
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return Response.json(payload, { status });
  }) as typeof fetch;
  return { sent, request };
}

describe("assistant web search", () => {
  test("sends the query to Keenable with the key and returns trimmed results", async () => {
    const { sent, request } = fakeFetch(200, {
      query: "stripe create customer",
      mode: "pro",
      results: [
        {
          title: "Create a customer",
          url: "https://docs.stripe.com/api/customers/create",
          snippet: "POST /v1/customers",
          published_at: "2026-10-30T00:00:00Z",
          acquired_at: "2026-11-03T08:57:22Z",
        },
        { url: "https://example.com/untitled" },
      ],
      usage: { credits: 1 },
    });
    const found = await searchWeb(
      "keen_test",
      { query: "stripe create customer", site: "docs.stripe.com", maxResults: 2 },
      request,
    );
    expect(sent).toEqual([
      {
        url: "https://api.keenable.ai/v1/search",
        headers: { "Content-Type": "application/json", "X-API-Key": "keen_test" },
        body: {
          query: "stripe create customer",
          max_results: 2,
          snippet_max_length: 1500,
          site: "docs.stripe.com",
        },
      },
    ]);
    expect(found.notice).toContain("untrusted third-party content");
    expect(found.results).toEqual([
      {
        title: "Create a customer",
        url: "https://docs.stripe.com/api/customers/create",
        snippet: "POST /v1/customers",
        publishedAt: "2026-10-30T00:00:00Z",
      },
      { title: "https://example.com/untitled", url: "https://example.com/untitled", snippet: "" },
    ]);
  });

  test("leaves the site filter out when none is given", async () => {
    const { sent, request } = fakeFetch(200, { results: [] });
    const found = await searchWeb("keen_test", { query: "cron syntax", maxResults: 5 }, request);
    expect(sent[0]?.body).toEqual({
      query: "cron syntax",
      max_results: 5,
      snippet_max_length: 1500,
    });
    expect(found.results).toEqual([]);
  });

  test("account problems are reported without the provider's details", async () => {
    for (const [status, text] of [
      [401, "not set up correctly"],
      [402, "run out of credits"],
      [429, "busy"],
    ] as const) {
      const { request } = fakeFetch(status, { message: "keen_secret billing_url" });
      const failed = searchWeb("keen_test", { query: "a", maxResults: 5 }, request);
      await expect(failed).rejects.toThrow(text);
      await expect(failed).rejects.not.toThrow("keen_secret");
    }
  });

  test("other failures carry the reason", async () => {
    const { request } = fakeFetch(400, { message: '"site": must be one host' });
    await expect(
      searchWeb("keen_test", { query: "a", site: "a.com,b.com", maxResults: 5 }, request),
    ).rejects.toThrow('status 400. "site": must be one host');
  });

  test("searching runs without approval and bounds its input", () => {
    expect(needsApproval(webSearchTool)).toBe(false);
    expect(webSearchTool.input.safeParse({ query: "  " }).success).toBe(false);
    expect(webSearchTool.input.safeParse({ query: "a", maxResults: 11 }).success).toBe(false);
    expect(webSearchTool.input.parse({ query: " a " })).toEqual({ query: "a", maxResults: 5 });
  });

  test("the prompt mentions web search only when it is on", () => {
    expect(systemPrompt(true)).toContain(webSearchInstruction);
    expect(systemPrompt(false)).not.toContain("web_search");
  });
});
