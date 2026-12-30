import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { blankAsUnset } from "../blank-as-unset.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp } from "../contract.ts";
import { headersOf } from "./api.ts";
import {
  apiBase,
  callFirecrawl,
  httpTimeoutOf,
  isCrawlRunning,
  isRecord,
  keepingId,
  listOf,
  maxTimeoutSeconds,
  maxWaitSeconds,
  numberOf,
  readCrawl,
  stringOf,
} from "./api.ts";
import type { CrawlRead, JsonRecord } from "./api.ts";
import {
  choicesOf,
  countryOf,
  idOf,
  isBlank,
  linesOf,
  listOptionOf,
  numberOptionOf,
  optionalTextOf,
  pageFormats,
  requireText,
  schemaOf,
  searchSources,
  urlOf,
} from "./input.ts";
import {
  cancelOutput,
  crawlOutput,
  creditsOutput,
  extractOutput,
  mapOutput,
  scrapeOutput,
  searchOutput,
} from "./outputs.ts";
import { firecrawlSamples } from "./samples.ts";
import { firecrawlSetup } from "./setup.ts";

const defaultTimeoutSeconds = 60;
const defaultWaitSeconds = 300;
const maxQueryLength = 500;
const maxSearchResults = 100;
const maxMapLinks = 100_000;
const maxCrawlPages = 10_000;
const maxWaitForMs = 60_000;
const maxCacheSeconds = 7 * 24 * 60 * 60;

const yesNo = ["no", "yes"] as const;
const proxies = ["auto", "basic", "enhanced"] as const;
const sitemaps = ["include", "skip", "only"] as const;
const timeRanges = ["any", "hour", "day", "week", "month", "year"] as const;

const timeRangeFilters: Record<(typeof timeRanges)[number], string | null> = {
  any: null,
  hour: "qdr:h",
  day: "qdr:d",
  week: "qdr:w",
  month: "qdr:m",
  year: "qdr:y",
};

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

const sitemapOptions = [
  { value: "include", label: "Use it along with the links on the pages" },
  { value: "skip", label: "Ignore it" },
  { value: "only", label: "Use only the sitemap" },
];

const timeoutConfig = blankAsUnset(
  z.coerce.number().min(1).max(maxTimeoutSeconds).default(defaultTimeoutSeconds),
);

const waitConfig = blankAsUnset(
  z.coerce.number().min(1).max(maxWaitSeconds).default(defaultWaitSeconds),
);

const pageConfig = {
  onlyMainContent: z.enum(yesNo).default("yes"),
  includeTags: z.json().default(""),
  excludeTags: z.json().default(""),
  waitFor: z.json().default(""),
  mobile: z.enum(yesNo).default("no"),
  maxAgeSeconds: z.json().default(""),
  country: z.json().default(""),
  proxy: z.enum(proxies).default("auto"),
};

type PageConfig = {
  onlyMainContent: (typeof yesNo)[number];
  includeTags: JsonValue;
  excludeTags: JsonValue;
  waitFor: JsonValue;
  mobile: (typeof yesNo)[number];
  maxAgeSeconds: JsonValue;
  country: JsonValue;
  proxy: (typeof proxies)[number];
};

const urlField = (help?: string): FieldSpec => ({
  kind: "text",
  name: "url",
  label: "URL",
  placeholder: "https://example.com/pricing",
  ...(help ? { help } : {}),
});

const formatsField: FieldSpec = {
  kind: "text",
  name: "formats",
  label: "Formats",
  placeholder: "markdown",
  help: `What to get back from each page, separated by commas. Any of ${pageFormats.join(", ")}.`,
};

const timeoutField: FieldSpec = {
  kind: "text",
  name: "timeoutSeconds",
  label: "Timeout in seconds",
  help: `How long Firecrawl may take. Up to ${maxTimeoutSeconds} seconds.`,
};

const waitFields: FieldSpec[] = [
  {
    kind: "text",
    name: "waitSeconds",
    label: "Wait up to, in seconds",
    help: `Up to ${maxWaitSeconds} seconds. When the crawl takes longer the node returns with finished set to false, and Get Crawl can pick it up later.`,
    showWhen: { field: "wait", equals: ["yes"] },
  },
];

const pageFields: FieldSpec[] = [
  {
    kind: "select",
    name: "onlyMainContent",
    label: "Only the main content",
    help: "Leaves out headers, navigation and footers.",
    options: yesNoOptions,
  },
  {
    kind: "text",
    name: "includeTags",
    label: "Only these tags",
    placeholder: "article, .post-body",
    help: "Optional. Tags, classes or IDs to keep, separated by commas.",
  },
  {
    kind: "text",
    name: "excludeTags",
    label: "Leave out these tags",
    placeholder: "nav, #comments",
    help: "Optional. Tags, classes or IDs to remove, separated by commas.",
  },
  {
    kind: "text",
    name: "waitFor",
    label: "Wait before reading, in milliseconds",
    placeholder: "0",
    help: `Optional. Gives a page that loads its content with JavaScript time to finish. Up to ${maxWaitForMs}.`,
  },
  {
    kind: "select",
    name: "mobile",
    label: "Load as a phone",
    options: yesNoOptions,
  },
  {
    kind: "text",
    name: "maxAgeSeconds",
    label: "Accept a cached copy up to, in seconds",
    placeholder: "172800",
    help: "Optional. Firecrawl answers from its cache when it has a copy this fresh, which is faster. 0 always loads the page again. Empty uses 2 days.",
  },
  {
    kind: "text",
    name: "country",
    label: "Country",
    placeholder: "US",
    help: "Optional. A two-letter country code to load the page from.",
  },
  {
    kind: "select",
    name: "proxy",
    label: "Proxy",
    help: "Enhanced gets past more bot protection but costs more credits.",
    options: [
      { value: "auto", label: "Automatic" },
      { value: "basic", label: "Basic" },
      { value: "enhanced", label: "Enhanced" },
    ],
  },
];

function strings(value: JsonValue | undefined) {
  return listOf(value).filter((item) => typeof item === "string");
}

function pageOptionsOf(config: PageConfig, formats: JsonRecord[]): JsonRecord {
  const includeTags = listOptionOf(config.includeTags);
  const excludeTags = listOptionOf(config.excludeTags);
  const waitFor = numberOptionOf(config.waitFor, {
    label: "Wait before reading",
    min: 0,
    max: maxWaitForMs,
    integer: true,
  });
  const maxAge = numberOptionOf(config.maxAgeSeconds, {
    label: "Accept a cached copy up to",
    min: 0,
    max: maxCacheSeconds,
  });
  const country = countryOf(config.country);
  return {
    formats,
    ...(config.onlyMainContent === "no" ? { onlyMainContent: false } : {}),
    ...(includeTags.length > 0 ? { includeTags } : {}),
    ...(excludeTags.length > 0 ? { excludeTags } : {}),
    ...(waitFor ? { waitFor } : {}),
    ...(config.mobile === "yes" ? { mobile: true } : {}),
    ...(maxAge !== null ? { maxAge: Math.round(maxAge * 1000) } : {}),
    ...(country ? { location: { country } } : {}),
    ...(config.proxy !== "auto" ? { proxy: config.proxy } : {}),
  };
}

function formatsOf(value: JsonValue | undefined): JsonRecord[] {
  const formats = choicesOf(value, pageFormats, "format");
  return (formats.length > 0 ? formats : ["markdown"]).map((type) => ({ type }));
}

function metadataOf(value: JsonValue | undefined) {
  const { sourceURL, ...rest } = isRecord(value) ? value : {};
  return {
    ...rest,
    title: stringOf(rest.title),
    description: stringOf(rest.description),
    language: stringOf(rest.language),
    sourceUrl: stringOf(sourceURL),
    statusCode: numberOf(rest.statusCode),
  };
}

function pageOf(value: JsonValue | undefined, fallbackUrl = "") {
  const page = isRecord(value) ? value : {};
  const metadata = metadataOf(page.metadata);
  const finalUrl = isRecord(page.metadata) ? stringOf(page.metadata.url) : null;
  return {
    url: finalUrl ?? metadata.sourceUrl ?? fallbackUrl,
    markdown: stringOf(page.markdown),
    summary: stringOf(page.summary),
    html: stringOf(page.html),
    rawHtml: stringOf(page.rawHtml),
    links: strings(page.links),
    images: strings(page.images),
    screenshot: stringOf(page.screenshot),
    metadata,
    warning: stringOf(page.warning),
  };
}

function crawlResultOf(id: string, read: CrawlRead) {
  if (read.status === "failed" && read.pages.length === 0) {
    throw new Error(`Firecrawl could not finish the crawl ${id}.`);
  }
  const pages = read.pages.map((page) => pageOf(page));
  return {
    id,
    status: read.status,
    finished: !isCrawlRunning(read.status),
    total: read.total,
    completed: read.completed,
    creditsUsed: read.creditsUsed,
    expiresAt: read.expiresAt,
    count: pages.length,
    hasMore: read.hasMore,
    nextCursor: read.nextCursor,
    pages,
  };
}

function creditsOf(body: JsonRecord) {
  const data = isRecord(body.data) ? body.data : {};
  return {
    remainingCredits: numberOf(data.remainingCredits) ?? 0,
    planCredits: numberOf(data.planCredits) ?? 0,
    billingPeriodStart: stringOf(data.billingPeriodStart),
    billingPeriodEnd: stringOf(data.billingPeriodEnd),
  };
}

async function scrapePage(input: {
  http: PluginHttp;
  values: InstallValues | null;
  signal?: AbortSignal;
  url: string;
  options: JsonRecord;
  timeoutSeconds: number;
}) {
  const body = await callFirecrawl({
    http: input.http,
    values: input.values,
    signal: input.signal,
    request: {
      method: "POST",
      url: `${apiBase}/scrape`,
      json: { url: input.url, ...input.options, timeout: input.timeoutSeconds * 1000 },
      timeoutMs: httpTimeoutOf(input.timeoutSeconds),
    },
  });
  return isRecord(body.data) ? body.data : {};
}

async function connectionMessage(http: PluginHttp, values: InstallValues) {
  const credits = creditsOf(
    await callFirecrawl({ http, values, request: { url: `${apiBase}/team/credit-usage` } }),
  );
  return `Connected to Firecrawl. ${credits.remainingCredits.toLocaleString("en-US")} credits left.`;
}

export const firecrawlPlugin = definePlugin({
  id: "firecrawl",
  name: "Firecrawl",
  description: "Scrape pages, search the web, and crawl whole sites into clean Markdown or data.",
  icon: "Globe",
  hosts: ["api.firecrawl.dev"],
  http: { maxTimeoutMs: httpTimeoutOf(maxTimeoutSeconds) },
  installs: {
    api_key: {
      httpAuth: ({ values }) => ({ headers: headersOf(values) }),
      label: "Firecrawl API key",
      description:
        "Scrape pages, search the web and crawl whole sites. Billed to your Firecrawl credits.",
      setupGuide: "/plugins/firecrawl/#set-up",
      setup: firecrawlSetup,
      fields: [{ kind: "secret", name: "apiKey", label: "API key", placeholder: "fc-..." }],
      test: ({ values, http }) => connectionMessage(http, values),
    },
  },
  actions: {
    scrape: {
      label: "Scrape",
      description: "Read one web page as Markdown, HTML, links or a screenshot.",
      keyPrefix: "scrape",
      install: "api_key",
      docs: {
        result:
          "{ url, markdown, summary, html, rawHtml, links, images, screenshot, metadata, warning }. Only the formats that were asked for are filled, and the rest are null or empty. metadata holds title, description, language, sourceUrl and statusCode.",
      },
      output: scrapeOutput,
      sample: firecrawlSamples.scrape,
      config: z.object({
        url: z.json().default(""),
        formats: z.json().default("markdown"),
        ...pageConfig,
        timeoutSeconds: timeoutConfig,
      }),
      fields: [urlField(), formatsField, ...pageFields, timeoutField],
      validate: (config) => (isBlank(config.url) ? "Enter a URL." : null),
      run: async ({ config, installed, http, signal }) => {
        const url = urlOf(config.url);
        const data = await scrapePage({
          http,
          values: installed,
          signal,
          url,
          options: pageOptionsOf(config, formatsOf(config.formats)),
          timeoutSeconds: config.timeoutSeconds,
        });
        return { output: pageOf(data, url) };
      },
    },
    extract: {
      label: "Extract Data",
      description: "Pull structured data out of a web page with a prompt or a JSON schema.",
      keyPrefix: "extract",
      install: "api_key",
      docs: {
        result:
          "{ url, data, metadata, warning }. data follows the schema when one is given, and otherwise has whatever shape the model chose for the prompt.",
      },
      output: extractOutput,
      sample: firecrawlSamples.extract,
      config: z.object({
        url: z.json().default(""),
        prompt: z.json().default(""),
        schema: z.json().default(""),
        ...pageConfig,
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        urlField(),
        {
          kind: "textarea",
          name: "prompt",
          label: "Prompt",
          rows: 3,
          placeholder: "Get the name and monthly price of every plan.",
          help: "What to pull out of the page. Optional when a schema is given.",
        },
        {
          kind: "code",
          name: "schema",
          label: "Schema",
          language: "json",
          placeholder:
            '{ "type": "object", "properties": { "plans": { "type": "array", "items": { "type": "object" } } } }',
          help: "Optional. A JSON Schema that the data must follow, so later nodes can rely on its fields.",
        },
        ...pageFields,
        timeoutField,
      ],
      validate: (config) => {
        if (isBlank(config.url)) return "Enter a URL.";
        return isBlank(config.prompt) && isBlank(config.schema)
          ? "Enter a prompt or a schema."
          : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const url = urlOf(config.url);
        const prompt = optionalTextOf(config.prompt);
        const schema = schemaOf(config.schema);
        if (!prompt && !schema) throw new Error("Enter a prompt or a schema.");
        const format: JsonRecord = {
          type: "json",
          ...(prompt ? { prompt } : {}),
          ...(schema ? { schema } : {}),
        };
        const data = await scrapePage({
          http,
          values: installed,
          signal,
          url,
          options: pageOptionsOf(config, [format]),
          timeoutSeconds: config.timeoutSeconds,
        });
        if (data.json === undefined || data.json === null) {
          throw new Error("Firecrawl did not return any data for this page.");
        }
        const page = pageOf(data, url);
        return {
          output: {
            url: page.url,
            data: data.json,
            metadata: page.metadata,
            warning: page.warning,
          },
        };
      },
    },
    search: {
      label: "Search",
      description: "Search the web, news or images, and optionally read each result.",
      keyPrefix: "search",
      install: "api_key",
      docs: {
        result:
          "{ count, creditsUsed, warning, web, news, images }. Each web result is { url, title, description, position, markdown }, and markdown is filled only when Read the pages is on. news and images are filled when they are among the sources.",
      },
      output: searchOutput,
      sample: firecrawlSamples.search,
      config: z.object({
        query: z.json().default(""),
        limit: z.json().default("10"),
        sources: z.json().default("web"),
        timeRange: z.enum(timeRanges).default("any"),
        location: z.json().default(""),
        country: z.json().default(""),
        includeDomains: z.json().default(""),
        excludeDomains: z.json().default(""),
        scrapeResults: z.enum(yesNo).default("no"),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Query",
          placeholder: "best open source workflow tools",
          help: `Up to ${maxQueryLength} characters. Operators such as site: and quotes work.`,
        },
        {
          kind: "text",
          name: "limit",
          label: "Most results",
          placeholder: "10",
          help: `From 1 to ${maxSearchResults}.`,
        },
        {
          kind: "text",
          name: "sources",
          label: "Sources",
          placeholder: "web",
          help: `Where to search, separated by commas. Any of ${searchSources.join(", ")}.`,
        },
        {
          kind: "select",
          name: "timeRange",
          label: "From the past",
          options: [
            { value: "any", label: "Any time" },
            { value: "hour", label: "Hour" },
            { value: "day", label: "Day" },
            { value: "week", label: "Week" },
            { value: "month", label: "Month" },
            { value: "year", label: "Year" },
          ],
        },
        {
          kind: "text",
          name: "location",
          label: "Location",
          placeholder: "Berlin, Germany",
          help: "Optional. A place to search from, so local results match.",
        },
        {
          kind: "text",
          name: "country",
          label: "Country",
          placeholder: "US",
          help: "Optional. A two-letter country code.",
        },
        {
          kind: "text",
          name: "includeDomains",
          label: "Only these sites",
          placeholder: "github.com, news.ycombinator.com",
          help: "Optional. Domains to keep, separated by commas.",
        },
        {
          kind: "text",
          name: "excludeDomains",
          label: "Leave out these sites",
          placeholder: "pinterest.com",
          help: "Optional. Domains to drop, separated by commas. Cannot be combined with Only these sites.",
        },
        {
          kind: "select",
          name: "scrapeResults",
          label: "Read the pages",
          help: "Also scrapes each web result into Markdown. Costs a credit for every page.",
          options: yesNoOptions,
        },
        timeoutField,
      ],
      validate: (config) => (isBlank(config.query) ? "Enter what to search for." : null),
      run: async ({ config, installed, http, signal }) => {
        const query = requireText(config.query, "Enter what to search for.");
        if (query.length > maxQueryLength) {
          throw new Error(`The query can be at most ${maxQueryLength} characters.`);
        }
        const limit =
          numberOptionOf(config.limit, {
            label: "Most results",
            min: 1,
            max: maxSearchResults,
            integer: true,
          }) ?? 10;
        const sources = choicesOf(config.sources, searchSources, "source");
        const tbs = timeRangeFilters[config.timeRange];
        const location = optionalTextOf(config.location);
        const country = countryOf(config.country);
        const includeDomains = listOptionOf(config.includeDomains);
        const excludeDomains = listOptionOf(config.excludeDomains);
        if (includeDomains.length > 0 && excludeDomains.length > 0) {
          throw new Error("Use either Only these sites or Leave out these sites, not both.");
        }
        const body = await callFirecrawl({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${apiBase}/search`,
            json: {
              query,
              limit,
              sources: (sources.length > 0 ? sources : ["web"]).map((type) => ({ type })),
              ...(tbs ? { tbs } : {}),
              ...(location ? { location } : {}),
              ...(country ? { country } : {}),
              ...(includeDomains.length > 0 ? { includeDomains } : {}),
              ...(excludeDomains.length > 0 ? { excludeDomains } : {}),
              ...(config.scrapeResults === "yes"
                ? { scrapeOptions: { formats: [{ type: "markdown" }] } }
                : {}),
              timeout: config.timeoutSeconds * 1000,
            },
            timeoutMs: httpTimeoutOf(config.timeoutSeconds),
          },
        });
        const data = isRecord(body.data) ? body.data : {};
        const rows = (value: JsonValue | undefined) =>
          listOf(value).map((item) => (isRecord(item) ? item : {}));
        const web = rows(data.web).map((item) => ({
          url: stringOf(item.url) ?? "",
          title: stringOf(item.title),
          description: stringOf(item.description),
          position: numberOf(item.position),
          markdown: stringOf(item.markdown),
        }));
        const news = rows(data.news).map((item) => ({
          url: stringOf(item.url) ?? "",
          title: stringOf(item.title),
          snippet: stringOf(item.snippet),
          date: stringOf(item.date),
          position: numberOf(item.position),
        }));
        const images = rows(data.images).map((item) => ({
          url: stringOf(item.url) ?? "",
          title: stringOf(item.title),
          imageUrl: stringOf(item.imageUrl),
          imageWidth: numberOf(item.imageWidth),
          imageHeight: numberOf(item.imageHeight),
          position: numberOf(item.position),
        }));
        return {
          output: {
            count: web.length + news.length + images.length,
            creditsUsed: numberOf(body.creditsUsed),
            warning: stringOf(body.warning),
            web,
            news,
            images,
          },
        };
      },
    },
    map: {
      label: "Map",
      description: "List the pages of a website without reading them.",
      keyPrefix: "map",
      install: "api_key",
      docs: {
        result:
          "{ count, links, warning }. Each link is { url, title, description }, and title and description are null when Firecrawl does not know them.",
      },
      output: mapOutput,
      sample: firecrawlSamples.map,
      config: z.object({
        url: z.json().default(""),
        search: z.json().default(""),
        limit: z.json().default("500"),
        sitemap: z.enum(sitemaps).default("include"),
        includeSubdomains: z.enum(yesNo).default("yes"),
        ignoreQueryParameters: z.enum(yesNo).default("yes"),
      }),
      fields: [
        urlField("The site to map."),
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "pricing",
          help: "Optional. Puts the pages that match this text first.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Most links",
          placeholder: "500",
          help: `From 1 to ${maxMapLinks}.`,
        },
        { kind: "select", name: "sitemap", label: "Sitemap", options: sitemapOptions },
        {
          kind: "select",
          name: "includeSubdomains",
          label: "Include subdomains",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "ignoreQueryParameters",
          label: "Treat links that differ only after the ? as one page",
          options: yesNoOptions,
        },
      ],
      validate: (config) => (isBlank(config.url) ? "Enter a URL." : null),
      run: async ({ config, installed, http, signal }) => {
        const url = urlOf(config.url);
        const search = optionalTextOf(config.search);
        const limit =
          numberOptionOf(config.limit, {
            label: "Most links",
            min: 1,
            max: maxMapLinks,
            integer: true,
          }) ?? 500;
        const body = await callFirecrawl({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${apiBase}/map`,
            json: {
              url,
              ...(search ? { search } : {}),
              limit,
              sitemap: config.sitemap,
              includeSubdomains: config.includeSubdomains === "yes",
              ignoreQueryParameters: config.ignoreQueryParameters === "yes",
            },
            timeoutMs: 120_000,
          },
        });
        const links = listOf(body.links).map((item) => {
          const link = isRecord(item) ? item : {};
          return {
            url: typeof item === "string" ? item : (stringOf(link.url) ?? ""),
            title: stringOf(link.title),
            description: stringOf(link.description),
          };
        });
        return { output: { count: links.length, links, warning: stringOf(body.warning) } };
      },
    },
    crawl: {
      label: "Crawl",
      description: "Follow the links of a website and read every page it finds.",
      keyPrefix: "crawl",
      install: "api_key",
      docs: {
        result:
          "{ id, status, finished, total, completed, creditsUsed, expiresAt, count, hasMore, nextCursor, pages }. Each page has the same fields as the output of Scrape. When finished is false the crawl is still running, and Get Crawl reads it later with the id. When hasMore is true, pass nextCursor to Get Crawl as Continue from. A failed crawl that read some pages returns them with status failed.",
      },
      output: crawlOutput,
      sample: firecrawlSamples.crawl,
      config: z.object({
        url: z.json().default(""),
        limit: z.json().default("50"),
        prompt: z.json().default(""),
        includePaths: z.json().default(""),
        excludePaths: z.json().default(""),
        maxDiscoveryDepth: z.json().default(""),
        sitemap: z.enum(sitemaps).default("include"),
        crawlEntireDomain: z.enum(yesNo).default("no"),
        allowSubdomains: z.enum(yesNo).default("no"),
        allowExternalLinks: z.enum(yesNo).default("no"),
        formats: z.json().default("markdown"),
        ...pageConfig,
        wait: z.enum(yesNo).default("yes"),
        waitSeconds: waitConfig,
      }),
      fields: [
        urlField("Where the crawl starts. Only pages under this address are followed by default."),
        {
          kind: "text",
          name: "limit",
          label: "Most pages",
          placeholder: "50",
          help: `From 1 to ${maxCrawlPages}. Each page costs at least one credit.`,
        },
        {
          kind: "textarea",
          name: "prompt",
          label: "Prompt",
          rows: 2,
          placeholder: "Only the blog posts from this year.",
          help: "Optional. Describes what to crawl in plain words, and Firecrawl works out the paths. The fields below win over it.",
        },
        {
          kind: "textarea",
          name: "includePaths",
          label: "Only these paths",
          rows: 2,
          placeholder: "^/blog/.*",
          help: "Optional. Regular expressions matched against the path, one per line.",
        },
        {
          kind: "textarea",
          name: "excludePaths",
          label: "Leave out these paths",
          rows: 2,
          placeholder: "^/tag/.*",
          help: "Optional. Regular expressions matched against the path, one per line.",
        },
        {
          kind: "text",
          name: "maxDiscoveryDepth",
          label: "Most links deep",
          placeholder: "No limit",
          help: "Optional. How many links away from the start a page may be.",
        },
        { kind: "select", name: "sitemap", label: "Sitemap", options: sitemapOptions },
        {
          kind: "select",
          name: "crawlEntireDomain",
          label: "Also follow links above the start address",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "allowSubdomains",
          label: "Follow links to subdomains",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "allowExternalLinks",
          label: "Follow links to other sites",
          options: yesNoOptions,
        },
        formatsField,
        ...pageFields,
        {
          kind: "select",
          name: "wait",
          label: "Wait for the crawl to finish",
          help: "No returns the id right away, for Get Crawl to read later.",
          options: yesNoOptions,
        },
        ...waitFields,
      ],
      validate: (config) => (isBlank(config.url) ? "Enter a URL." : null),
      run: async ({ config, installed, http, signal }) => {
        const url = urlOf(config.url);
        const limit =
          numberOptionOf(config.limit, {
            label: "Most pages",
            min: 1,
            max: maxCrawlPages,
            integer: true,
          }) ?? 50;
        const prompt = optionalTextOf(config.prompt);
        const includePaths = linesOf(config.includePaths);
        const excludePaths = linesOf(config.excludePaths);
        const depth = numberOptionOf(config.maxDiscoveryDepth, {
          label: "Most links deep",
          min: 0,
          max: 1000,
          integer: true,
        });
        const started = await callFirecrawl({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${apiBase}/crawl`,
            json: {
              url,
              limit,
              ...(prompt ? { prompt } : {}),
              ...(includePaths.length > 0 ? { includePaths } : {}),
              ...(excludePaths.length > 0 ? { excludePaths } : {}),
              ...(depth !== null ? { maxDiscoveryDepth: depth } : {}),
              sitemap: config.sitemap,
              ...(config.crawlEntireDomain === "yes" ? { crawlEntireDomain: true } : {}),
              ...(config.allowSubdomains === "yes" ? { allowSubdomains: true } : {}),
              ...(config.allowExternalLinks === "yes" ? { allowExternalLinks: true } : {}),
              scrapeOptions: pageOptionsOf(config, formatsOf(config.formats)),
            },
            timeoutMs: 60_000,
          },
        });
        const id = stringOf(started.id);
        if (!id) throw new Error("Firecrawl did not return the ID of the crawl.");
        if (config.wait === "no") {
          return {
            output: crawlResultOf(id, {
              status: "scraping",
              total: 0,
              completed: 0,
              creditsUsed: 0,
              expiresAt: null,
              pages: [],
              hasMore: false,
              nextCursor: null,
            }),
          };
        }
        const read = await readCrawl({
          http,
          values: installed,
          signal,
          id,
          waitMs: config.waitSeconds * 1000,
          maxPages: limit,
        }).catch(
          keepingId(
            `The crawl ${id} was started and may still be spending credits. Read it with Get Crawl, or stop it with Cancel Crawl, instead of starting another one.`,
          ),
        );
        return { output: crawlResultOf(id, read) };
      },
    },
    get_crawl: {
      label: "Get Crawl",
      description: "Check on a crawl and read the pages it has scraped.",
      keyPrefix: "crawl",
      install: "api_key",
      docs: {
        result:
          "{ id, status, finished, total, completed, creditsUsed, expiresAt, count, hasMore, nextCursor, pages }. status is scraping, completed, cancelled or failed, and a failed crawl stops the node only when it has no pages. When hasMore is true, pass nextCursor as Continue from to read on. Firecrawl keeps the pages for 24 hours after the crawl.",
      },
      output: crawlOutput,
      sample: firecrawlSamples.get_crawl,
      config: z.object({
        crawlId: z.json().default(""),
        maxPages: z.json().default("100"),
        cursor: z.json().default(""),
        wait: z.enum(yesNo).default("no"),
        waitSeconds: waitConfig,
      }),
      fields: [
        {
          kind: "text",
          name: "crawlId",
          label: "Crawl ID",
          placeholder: "{{ nodes.crawl_1.id }}",
          help: "The id from a Crawl node.",
        },
        {
          kind: "text",
          name: "maxPages",
          label: "Most pages",
          placeholder: "100",
          help: `From 1 to ${maxCrawlPages}. hasMore is true when the crawl holds more.`,
        },
        {
          kind: "text",
          name: "cursor",
          label: "Continue from",
          placeholder: "{{ nodes.crawl_1.nextCursor }}",
          help: "Optional. The nextCursor of an earlier read, to get the pages after it.",
        },
        {
          kind: "select",
          name: "wait",
          label: "Wait for the crawl to finish",
          options: yesNoOptions,
        },
        ...waitFields,
      ],
      validate: (config) => (isBlank(config.crawlId) ? "Enter a crawl ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.crawlId, "crawl ID");
        const maxPages =
          numberOptionOf(config.maxPages, {
            label: "Most pages",
            min: 1,
            max: maxCrawlPages,
            integer: true,
          }) ?? 100;
        const skip = numberOptionOf(config.cursor, {
          label: "Continue from",
          min: 0,
          max: 10_000_000,
          integer: true,
        });
        const read = await readCrawl({
          http,
          values: installed,
          signal,
          id,
          waitMs: config.wait === "yes" ? config.waitSeconds * 1000 : 0,
          maxPages,
          skip: skip ?? 0,
        });
        return { output: crawlResultOf(id, read) };
      },
    },
    cancel_crawl: {
      label: "Cancel Crawl",
      description: "Stop a crawl that is still running.",
      keyPrefix: "cancel",
      install: "api_key",
      docs: {
        result:
          "{ id, status }. status is cancelled. Pages scraped before the cancel still cost credits, and Get Crawl can still read them.",
      },
      output: cancelOutput,
      sample: firecrawlSamples.cancel_crawl,
      config: z.object({ crawlId: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "crawlId",
          label: "Crawl ID",
          placeholder: "{{ nodes.crawl_1.id }}",
          help: "The id from a Crawl node.",
        },
      ],
      validate: (config) => (isBlank(config.crawlId) ? "Enter a crawl ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.crawlId, "crawl ID");
        const body = await callFirecrawl({
          http,
          values: installed,
          signal,
          missing: "that crawl. It may already be over",
          request: { method: "DELETE", url: `${apiBase}/crawl/${encodeURIComponent(id)}` },
        });
        return { output: { id, status: stringOf(body.status) ?? "cancelled" } };
      },
    },
    get_credit_usage: {
      label: "Get Credit Usage",
      description: "Check how many Firecrawl credits are left in this billing period.",
      keyPrefix: "credits",
      install: "api_key",
      docs: {
        result:
          "{ remainingCredits, planCredits, billingPeriodStart, billingPeriodEnd }. The dates are ISO dates, and null on plans without a billing period.",
      },
      output: creditsOutput,
      sample: firecrawlSamples.get_credit_usage,
      config: z.object({}),
      fields: [],
      run: async ({ installed, http, signal }) => {
        const body = await callFirecrawl({
          http,
          values: installed,
          signal,
          request: { url: `${apiBase}/team/credit-usage` },
        });
        return { output: creditsOf(body) };
      },
    },
  },
});
