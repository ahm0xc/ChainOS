import type { JsonValue } from "../../graph.ts";
import type { WebsetEvent } from "./trigger-outputs.ts";
import { websetItemSample, websetSample } from "./websets.ts";

const run = {
  eventId: "event_01jk8m2x3y4z",
  eventType: "monitor.run.completed",
  monitorId: "mon_01jk8m2x3y4z",
  runId: "run_01jk8m2x3y4z",
  status: "completed",
  failReason: null,
};

const eventItem = {
  ...websetItemSample,
  enrichments: Object.fromEntries(
    websetItemSample.enrichmentList.map((enrichment) => [enrichment.id, enrichment.value]),
  ),
  enrichmentList: websetItemSample.enrichmentList.map((enrichment) => ({
    ...enrichment,
    title: enrichment.id,
  })),
} satisfies JsonValue;

export const exaTriggerSamples = {
  search_monitor: {
    ...run,
    count: 1,
    results: [
      {
        title: "A Guide to Web Scraping",
        url: "https://example.com/blog/web-scraping-guide",
        id: "https://example.com/blog/web-scraping-guide",
        publishedDate: "2026-11-02T00:00:00.000Z",
        author: "Ada Lovelace",
        image: null,
        favicon: "https://example.com/favicon.ico",
        text: null,
        highlights: ["Collect data from websites only where the terms of use allow it."],
        summary: null,
      },
    ],
    output: "One new guide to web scraping was published.",
    grounding: [],
    startedAt: "2026-12-23T09:00:00.000Z",
    completedAt: "2026-12-23T09:00:04.000Z",
    createdAt: "2026-12-23T09:00:05.000Z",
  } satisfies JsonValue,
  page_change: {
    ...run,
    changed: true,
    changedCount: 1,
    changes: [
      {
        url: "https://example.com/pricing",
        content: "The Pro plan went from $20 to $25 a month.",
        diff: "- Pro: $20 a month\n+ Pro: $25 a month",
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
    ],
    hasMore: false,
    completedAt: "2026-12-23T09:00:04.000Z",
    createdAt: "2026-12-23T09:00:05.000Z",
  } satisfies JsonValue,
  webset_event: (event: WebsetEvent): JsonValue => ({
    eventId: "event_01jk8m2x3y4z",
    eventType: event,
    websetId: websetSample.id,
    createdAt: "2026-12-23T09:00:05.000Z",
    item: event.startsWith("webset.item.") ? eventItem : null,
    webset: event === "webset.idle" ? websetSample : null,
    search: event.startsWith("webset.search.") ? websetSample.searches[0]! : null,
  }),
};
