import type { JsonValue } from "../../graph.ts";

const agent = {
  runId: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  status: "COMPLETED",
  result: {
    plans: [
      { name: "Starter", price: 0 },
      { name: "Pro", price: 29 },
    ],
  },
  steps: 7,
  startedAt: "2026-01-15T09:30:00Z",
  finishedAt: "2026-01-15T09:30:41Z",
} satisfies JsonValue;

const search = {
  query: "open source workflow automation",
  page: 0,
  count: 1,
  results: [
    {
      position: 1,
      title: "Example Domain",
      url: "https://example.com/",
      snippet: "This domain is for use in documentation examples.",
      siteName: "example.com",
      date: null,
      publisher: null,
      authors: [],
      year: null,
      content: null,
      contentError: null,
    },
  ],
} satisfies JsonValue;

const fetch = {
  pages: [
    {
      url: "https://example.com",
      finalUrl: "https://example.com/",
      title: "Example Domain",
      description: null,
      language: "en",
      author: null,
      publishedDate: null,
      text: "# Example Domain\n\nThis domain is for use in documentation examples.",
      links: [],
      imageLinks: [],
    },
  ],
  errors: [],
} satisfies JsonValue;

export const tinyfishSamples = { agent, search, fetch };
