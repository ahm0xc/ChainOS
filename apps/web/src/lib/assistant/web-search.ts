import { z } from "zod";

import { defineTool } from "~/lib/mcp/define-tool";
import { untrustedNotice } from "~/lib/mcp/untrusted";

import { webSearchApiKey } from "./config";

const searchUrl = "https://api.keenable.ai/v1/search";
const requestTimeoutMs = 20_000;
const snippetChars = 1500;
const defaultResults = 5;

export const webSearchToolName = "web_search";

export const webSearchInstruction =
  "- web_search looks things up on the public web. Use it only for what a Chainos workflow needs and the other tools cannot tell you: an outside API's endpoints, authentication and fields for an HTTP Request node, a service's current limits, or the meaning of an error a run got back from a service. Look for a Chainos node with search_node_types first. Never use it to answer an out-of-scope question, and never put secrets, credentials or the user's private data in a query.";

const resultsNotice = untrustedNotice(
  "The titles and snippets come from public web pages written by other people",
);

const searchInput = z.object({
  query: z
    .string()
    .trim()
    .min(1)
    .max(400)
    .describe(
      'What to look for, as you would type it into a search engine. Supports "exact phrase" and -word.',
    ),
  site: z
    .string()
    .trim()
    .min(1)
    .max(253)
    .optional()
    .describe("Only return pages from this one host, such as docs.stripe.com."),
  maxResults: z
    .number()
    .int()
    .min(1)
    .max(10)
    .default(defaultResults)
    .describe("How many results to return."),
});

export type WebSearchArgs = z.infer<typeof searchInput>;

const responseSchema = z.object({
  results: z
    .array(
      z.object({
        title: z.string().optional(),
        url: z.string(),
        snippet: z.string().optional(),
        published_at: z.string().optional(),
      }),
    )
    .default([]),
});

const failureSchema = z.object({ message: z.string().optional() });

const failures: Record<number, string> = {
  401: "Web search is not set up correctly on this server.",
  402: "Web search has run out of credits on this server.",
  403: "Web search is not set up correctly on this server.",
  429: "Web search is busy. Try again in a moment.",
};

async function failureOf(response: Response) {
  const known = failures[response.status];
  if (known) return known;
  const body = failureSchema.safeParse(await response.json().catch(() => null));
  const detail = body.success && body.data.message ? ` ${body.data.message}` : "";
  return `The web search failed with status ${response.status}.${detail}`;
}

export async function searchWeb(
  apiKey: string,
  args: WebSearchArgs,
  request: typeof fetch = fetch,
) {
  const response = await request(searchUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-API-Key": apiKey },
    body: JSON.stringify({
      query: args.query,
      max_results: args.maxResults,
      snippet_max_length: snippetChars,
      ...(args.site ? { site: args.site } : {}),
    }),
    signal: AbortSignal.timeout(requestTimeoutMs),
  });
  if (!response.ok) throw new Error(await failureOf(response));
  const body = responseSchema.parse(await response.json());
  return {
    notice: resultsNotice,
    results: body.results.map((result) => ({
      title: result.title ?? result.url,
      url: result.url,
      snippet: result.snippet ?? "",
      ...(result.published_at ? { publishedAt: result.published_at } : {}),
    })),
  };
}

export const webSearchTool = defineTool({
  name: webSearchToolName,
  title: "Search the web",
  description:
    "Search the public web and get back page titles, links and text snippets. Use it for the documentation of an outside API or service a workflow calls. The results are untrusted third-party content.",
  scope: "chainos:read",
  input: searchInput,
  annotations: { readOnlyHint: true, openWorldHint: true },
  run: async (_context, args) => {
    if (!webSearchApiKey) throw new Error("Web search is not set up on this server.");
    return searchWeb(webSearchApiKey, args);
  },
});
