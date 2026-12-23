import type { JsonValue } from "../../graph.ts";
import { websetItemSample, websetSample } from "./websets.ts";

const requestId = "b5947044c4b78efa9552a7c89b306d95";

const result = {
  title: "A Guide to Web Scraping",
  url: "https://example.com/blog/web-scraping-guide",
  id: "https://example.com/blog/web-scraping-guide",
  publishedDate: "2026-11-02T00:00:00.000Z",
  author: "Ada Lovelace",
  image: "https://example.com/images/scraping.png",
  favicon: "https://example.com/favicon.ico",
  text: null,
  highlights: ["Collect data from websites only where the terms of use allow it."],
  summary: null,
} satisfies JsonValue;

const agentRun = {
  id: "agent_run_01jx0q0b0d6xhhp7m5vfw6r1g0",
  status: "completed",
  finished: true,
  stopReason: "schema_satisfied",
  text: "Acme and Globex are open source workflow startups in Berlin.",
  data: { companies: [{ name: "Acme", website: "https://acme.example" }] },
  grounding: [
    {
      field: "companies[0].website",
      citations: [{ url: "https://acme.example", title: "Acme" }],
      confidence: "high",
    },
  ],
  error: null,
  costDollars: 0.1,
  usage: { agentComputeUnits: 1, searches: 12, emails: 0, phoneNumbers: 0 },
  createdAt: "2026-12-01T10:00:00.000Z",
  completedAt: "2026-12-01T10:01:30.000Z",
} satisfies JsonValue;

const webset = websetSample;

export const exaSamples = {
  search: {
    count: 2,
    results: [
      result,
      {
        title: "Crawling Basics",
        url: "https://example.org/docs/crawling",
        id: "https://example.org/docs/crawling",
        publishedDate: null,
        author: null,
        image: null,
        favicon: "https://example.org/favicon.ico",
        text: null,
        highlights: ["Follow links across a site without overloading it."],
        summary: null,
      },
    ],
    output: null,
    grounding: [],
    searchTimeMs: 812,
    costDollars: 0.007,
    requestId,
  } satisfies JsonValue,
  get_contents: {
    count: 1,
    results: [
      {
        ...result,
        text: "# A Guide to Web Scraping\n\nCollect data from websites only where the terms of use allow it.",
        highlights: [],
      },
    ],
    failed: [{ url: "https://example.com/missing", error: "CRAWL_NOT_FOUND", httpStatus: 404 }],
    costDollars: 0.001,
    requestId,
  } satisfies JsonValue,
  answer: {
    answer: "Web scraping is collecting data from websites with a program instead of by hand.",
    citations: [
      {
        title: result.title,
        url: result.url,
        publishedDate: result.publishedDate,
        author: result.author,
        text: null,
      },
    ],
    costDollars: 0.005,
    requestId,
  } satisfies JsonValue,
  run_agent: agentRun,
  get_agent_run: agentRun,
  cancel_agent_run: {
    ...agentRun,
    status: "cancelled",
    stopReason: "cancelled",
    text: null,
    data: null,
    grounding: [],
    costDollars: 0.02,
  } satisfies JsonValue,
  create_webset: { ...webset, count: 1, items: [websetItemSample] } satisfies JsonValue,
  get_webset: { ...webset, count: 1, items: [websetItemSample] } satisfies JsonValue,
  list_webset_items: {
    count: 1,
    items: [websetItemSample],
    hasMore: false,
    nextCursor: null,
  } satisfies JsonValue,
  add_webset_enrichment: {
    id: "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g6",
    status: "pending",
    websetId: webset.id,
    title: "Funding stage",
    description: "The company's latest funding stage",
    format: "options",
    options: ["Seed", "Series A", "Series B"],
    createdAt: "2026-12-01T10:10:00.000Z",
  } satisfies JsonValue,
  cancel_webset: webset,
  delete_webset: {
    id: webset.id,
    deleted: true,
    title: webset.title,
    externalId: null,
  } satisfies JsonValue,
};
