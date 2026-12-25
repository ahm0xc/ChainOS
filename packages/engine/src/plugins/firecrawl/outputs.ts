import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const metadataOutput = out.record(
  "What Firecrawl read from the page's head and response, with any other tags the page has.",
  {
    title: out.nullable(out.string("The page title.", "Example Domain")),
    description: out.nullable(out.string("The page's meta description.")),
    language: out.nullable(out.string("The page language.", "en")),
    sourceUrl: out.nullable(out.string("The URL that was asked for.", "https://example.com")),
    statusCode: out.nullable(out.number("The status the site answered with.", 200)),
  },
);

const warningOutput = out.nullable(
  out.string("A note from Firecrawl, such as content that was cut short."),
);

const pageFields: Record<string, OutputShape> = {
  url: out.string("The address of the page after redirects.", "https://example.com/"),
  markdown: out.nullable(out.string("The page as Markdown, when that format was asked for.")),
  summary: out.nullable(out.string("A short summary of the page, when asked for.")),
  html: out.nullable(out.string("The cleaned HTML, when asked for.")),
  rawHtml: out.nullable(out.string("The HTML exactly as the site sent it, when asked for.")),
  links: out.list(
    out.string("One link.", "https://example.com/about"),
    "The links on the page, when asked for.",
  ),
  images: out.list(
    out.string("One image address.", "https://example.com/logo.png"),
    "The images on the page, when asked for.",
  ),
  screenshot: out.nullable(
    out.string("A link to a screenshot of the page, when asked for. It expires after a day."),
  ),
  metadata: metadataOutput,
  warning: warningOutput,
};

export const scrapeOutput = out.object(pageFields, "The scraped page.");

export const extractOutput = out.object(
  {
    url: pageFields.url!,
    data: out.unknown("The extracted data, shaped like the schema when one was given."),
    metadata: metadataOutput,
    warning: warningOutput,
  },
  "The data extracted from the page.",
);

export const searchOutput = out.object(
  {
    count: out.number("How many results came back in all.", 3),
    creditsUsed: out.nullable(out.number("The credits Firecrawl billed for the search.", 2)),
    warning: warningOutput,
    web: out.list(
      out.object(
        {
          url: out.string("The address of the result.", "https://example.com/"),
          title: out.nullable(out.string("The title of the result.", "Example Domain")),
          description: out.nullable(out.string("The snippet shown for the result.")),
          position: out.nullable(out.number("Its place in the results, from 1.", 1)),
          markdown: out.nullable(
            out.string("The page as Markdown, when Read the pages is turned on."),
          ),
        },
        "One web result.",
      ),
      "The web results.",
    ),
    news: out.list(
      out.object(
        {
          url: out.string("The address of the article.", "https://example.com/news/launch"),
          title: out.nullable(out.string("The headline.")),
          snippet: out.nullable(out.string("The first lines of the article.")),
          date: out.nullable(out.string("When it was published, as the source wrote it.")),
          position: out.nullable(out.number("Its place in the results, from 1.", 1)),
        },
        "One news result.",
      ),
      "The news results, when News is one of the sources.",
    ),
    images: out.list(
      out.object(
        {
          url: out.string("The page the image is on.", "https://example.com/gallery"),
          title: out.nullable(out.string("The title of the image.")),
          imageUrl: out.nullable(out.string("The address of the image file.")),
          imageWidth: out.nullable(out.number("The width in pixels.", 1200)),
          imageHeight: out.nullable(out.number("The height in pixels.", 800)),
          position: out.nullable(out.number("Its place in the results, from 1.", 1)),
        },
        "One image result.",
      ),
      "The image results, when Images is one of the sources.",
    ),
  },
  "The search results.",
);

export const mapOutput = out.object(
  {
    count: out.number("How many links were found.", 2),
    links: out.list(
      out.object(
        {
          url: out.string("The address of the page.", "https://example.com/pricing"),
          title: out.nullable(out.string("The page title, when Firecrawl knows it.")),
          description: out.nullable(out.string("The page description, when Firecrawl knows it.")),
        },
        "One page of the site.",
      ),
      "The pages of the site.",
    ),
    warning: warningOutput,
  },
  "The pages found on the site.",
);

export const crawlOutput = out.object(
  {
    id: out.string(
      "The ID of the crawl. Get Crawl and Cancel Crawl take it.",
      "4f1c9d2e-7a3b-4c5d-9e8f-0a1b2c3d4e5f",
    ),
    status: out.string("scraping, completed, cancelled or failed.", "completed"),
    finished: out.boolean("Whether the crawl is over."),
    total: out.number("How many pages the crawl has found so far.", 12),
    completed: out.number("How many of them are scraped.", 12),
    creditsUsed: out.number("The credits Firecrawl billed so far.", 12),
    expiresAt: out.nullable(
      out.string("When Firecrawl deletes the results, as an ISO date.", "2027-01-15T09:30:00.000Z"),
    ),
    count: out.number("How many pages are in pages.", 12),
    hasMore: out.boolean("Whether the crawl holds more pages than were returned."),
    nextCursor: out.nullable(
      out.string("Pass this to Get Crawl as Continue from to read the pages after these."),
    ),
    pages: out.list(
      out.object(pageFields, "One crawled page."),
      "The pages scraped so far. Empty when the node did not wait.",
    ),
  },
  "The crawl and the pages it scraped.",
);

export const cancelOutput = out.object(
  {
    id: out.string("The ID of the crawl.", "4f1c9d2e-7a3b-4c5d-9e8f-0a1b2c3d4e5f"),
    status: out.string("cancelled once Firecrawl has stopped it.", "cancelled"),
  },
  "The cancelled crawl.",
);

export const creditsOutput = out.object(
  {
    remainingCredits: out.number("The credits left in this billing period.", 48250),
    planCredits: out.number("The credits the plan includes per period.", 100000),
    billingPeriodStart: out.nullable(
      out.string("When the period started, as an ISO date.", "2027-01-01T00:00:00.000Z"),
    ),
    billingPeriodEnd: out.nullable(
      out.string("When the credits reset, as an ISO date.", "2027-02-01T00:00:00.000Z"),
    ),
  },
  "The credits left on the Firecrawl account.",
);
