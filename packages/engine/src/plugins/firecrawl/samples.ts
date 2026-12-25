import type { JsonValue } from "../../graph.ts";

const page = {
  url: "https://example.com/",
  markdown:
    "# Example Domain\n\nThis domain is for use in documentation examples without needing permission.",
  summary: null,
  html: null,
  rawHtml: null,
  links: [],
  images: [],
  screenshot: null,
  metadata: {
    title: "Example Domain",
    description: null,
    language: "en",
    sourceUrl: "https://example.com",
    statusCode: 200,
  },
  warning: null,
} satisfies JsonValue;

const crawlId = "4f1c9d2e-7a3b-4c5d-9e8f-0a1b2c3d4e5f";

const crawl = {
  id: crawlId,
  status: "completed",
  finished: true,
  total: 2,
  completed: 2,
  creditsUsed: 2,
  expiresAt: "2027-01-15T09:30:00.000Z",
  count: 2,
  hasMore: false,
  nextCursor: null,
  pages: [
    page,
    {
      ...page,
      url: "https://example.com/pricing",
      markdown: "# Pricing\n\nStart for free. Upgrade when you need more.",
      metadata: {
        title: "Pricing",
        description: "Plans for every team.",
        language: "en",
        sourceUrl: "https://example.com/pricing",
        statusCode: 200,
      },
    },
  ],
} satisfies JsonValue;

export const firecrawlSamples = {
  scrape: page,
  extract: {
    url: "https://example.com/pricing",
    data: {
      plans: [
        { name: "Starter", pricePerMonth: 0 },
        { name: "Team", pricePerMonth: 29 },
      ],
    },
    metadata: {
      title: "Pricing",
      description: "Plans for every team.",
      language: "en",
      sourceUrl: "https://example.com/pricing",
      statusCode: 200,
    },
    warning: null,
  } satisfies JsonValue,
  search: {
    count: 2,
    creditsUsed: 2,
    warning: null,
    web: [
      {
        url: "https://example.com/blog/web-scraping-guide",
        title: "A Guide to Web Scraping",
        description: "How to collect data from websites, and when you should not.",
        position: 1,
        markdown: null,
      },
      {
        url: "https://example.org/docs/crawling",
        title: "Crawling Basics",
        description: "Follow links across a site without overloading it.",
        position: 2,
        markdown: null,
      },
    ],
    news: [],
    images: [],
  } satisfies JsonValue,
  map: {
    count: 3,
    links: [
      { url: "https://example.com/", title: "Example Domain", description: null },
      {
        url: "https://example.com/pricing",
        title: "Pricing",
        description: "Plans for every team.",
      },
      { url: "https://example.com/blog", title: null, description: null },
    ],
    warning: null,
  } satisfies JsonValue,
  crawl,
  get_crawl: crawl,
  cancel_crawl: { id: crawlId, status: "cancelled" } satisfies JsonValue,
  get_credit_usage: {
    remainingCredits: 48250,
    planCredits: 100000,
    billingPeriodStart: "2027-01-01T00:00:00.000Z",
    billingPeriodEnd: "2027-02-01T00:00:00.000Z",
  } satisfies JsonValue,
};
