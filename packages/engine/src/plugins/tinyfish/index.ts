import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { InstallValues, PluginHttp } from "../contract.ts";
import { headersOf } from "./api.ts";
import {
  agentBase,
  callTinyfish,
  countryOf,
  fetchBase,
  httpTimeoutOf,
  integerOptionOf,
  isBlank,
  isRecord,
  listOf,
  listOptionOf,
  urlListOf,
  maxAgentSeconds,
  maxRunWaitMs,
  numberOf,
  optionalTextOf,
  requireText,
  schemaOf,
  searchBase,
  stringOf,
  stringsOf,
  urlOf,
  waitForRun,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { agentOutput, fetchOutput, searchOutput } from "./outputs.ts";
import { tinyfishSamples } from "./samples.ts";
import { tinyfishSetup } from "./setup.ts";

const yesNo = ["no", "yes"] as const;
const browserProfiles = ["lite", "stealth"] as const;
const agentModes = ["default", "strict"] as const;
const searchTypes = ["web", "news", "research_paper"] as const;
const fetchFormats = ["markdown", "html", "json"] as const;

const defaultAgentSeconds = 300;
const maxSteps = 500;
const maxQueryLength = 2000;
const maxFetchUrls = 10;
const maxSearchPage = 10;
const maxRecencyMinutes = 5_256_000;
const fetchTimeoutMs = 120_000;
const startTimeoutMs = 60_000;
const searchTimeoutMs = 60_000;

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

function datePartOf(value: JsonValue, label: string) {
  const date = optionalTextOf(value);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`${label} must be a date such as 2026-06-01.`);
  }
  return date;
}

function runOf(body: JsonRecord) {
  const result = body.result ?? null;
  return {
    runId: stringOf(body.run_id),
    status: stringOf(body.status) ?? "",
    result,
    steps: numberOf(body.num_of_steps),
    startedAt: stringOf(body.started_at),
    finishedAt: stringOf(body.finished_at),
  };
}

function runFailureOf(body: JsonRecord) {
  const error = isRecord(body.error) ? body.error : {};
  const message = stringOf(error.message) ?? "The agent did not finish the goal.";
  const hint = isRecord(body.profile_hint) ? stringOf(body.profile_hint.message) : null;
  if (stringOf(error.category) === "BILLING_FAILURE") {
    return `TinyFish stopped the run because the wallet is out of funds. Add money at https://agent.tinyfish.ai/wallet. ${message}`;
  }
  return hint
    ? `The TinyFish agent failed: ${message} ${hint}`
    : `The TinyFish agent failed: ${message}`;
}

function finishedRunOf(body: JsonRecord) {
  if (body.status === "COMPLETED") return runOf(body);
  if (body.status === "FAILED") throw new Error(runFailureOf(body));
  if (body.status === "CANCELLED") throw new Error("The TinyFish run was cancelled.");
  throw new Error("TinyFish did not say how the run ended.");
}

function searchResultOf(value: JsonValue) {
  const item = isRecord(value) ? value : {};
  const page = isRecord(item.fetch) ? item.fetch : null;
  const fetchError = isRecord(item.fetch_error) ? item.fetch_error : null;
  return {
    position: numberOf(item.position),
    title: stringOf(item.title) ?? "",
    url: stringOf(item.url) ?? "",
    snippet: stringOf(item.snippet) ?? "",
    siteName: stringOf(item.site_name),
    date: stringOf(item.date),
    publisher: stringOf(item.publisher),
    authors: stringsOf(item.authors),
    year: numberOf(item.year),
    content: page ? stringOf(page.text) : null,
    contentError: fetchError ? stringOf(fetchError.error) : null,
  };
}

function pageOf(value: JsonValue) {
  const item = isRecord(value) ? value : {};
  return {
    url: stringOf(item.url) ?? "",
    finalUrl: stringOf(item.final_url),
    title: stringOf(item.title),
    description: stringOf(item.description),
    language: stringOf(item.language),
    author: stringOf(item.author),
    publishedDate: stringOf(item.published_date),
    text: item.text ?? null,
    links: stringsOf(item.links),
    imageLinks: stringsOf(item.image_links),
  };
}

function fetchErrorOf(value: JsonValue) {
  const item = isRecord(value) ? value : {};
  return {
    url: stringOf(item.url) ?? "",
    error: stringOf(item.error) ?? "unknown",
    status: numberOf(item.status),
  };
}

async function connectionMessage(http: PluginHttp, values: InstallValues) {
  await callTinyfish({
    http,
    values,
    request: { url: searchBase, query: { query: "tinyfish" }, timeoutMs: searchTimeoutMs },
  });
  return "Connected to TinyFish.";
}

export const tinyfishPlugin = definePlugin({
  id: "tinyfish",
  name: "TinyFish",
  description: "Run AI web agents on real websites, search the web and read pages as Markdown.",
  icon: "Globe",
  hosts: ["agent.tinyfish.ai", "api.search.tinyfish.ai", "api.fetch.tinyfish.ai"],
  installs: {
    api_key: {
      httpAuth: ({ values }) => ({ headers: headersOf(values) }),
      label: "TinyFish API key",
      description:
        "Run web agents, search and fetch pages. Agent runs are billed to your TinyFish wallet.",
      setupGuide: "/plugins/tinyfish/#set-up",
      setup: tinyfishSetup,
      fields: [{ kind: "secret", name: "apiKey", label: "API key" }],
      test: ({ values, http }) => connectionMessage(http, values),
    },
  },
  actions: {
    run_agent: {
      label: "Run Agent",
      description: "Give an AI agent a goal and a website, and get the result back as JSON.",
      keyPrefix: "agent",
      install: "api_key",
      docs: {
        result:
          "{ runId, status, result, steps, startedAt, finishedAt }. result is the JSON the agent returned, shaped like the output schema when one was given. A failed run stops the workflow with the reason.",
      },
      output: agentOutput,
      sample: tinyfishSamples.agent,
      config: z.object({
        url: z.json().default(""),
        goal: z.json().default(""),
        outputSchema: z.json().default(""),
        browserProfile: z.enum(browserProfiles).default("lite"),
        mode: z.enum(agentModes).default("default"),
        maxSteps: z.json().default(""),
        timeoutSeconds: z.json().default(""),
        proxyCountry: z.json().default(""),
        useProfile: z.enum(yesNo).default("no"),
        profileId: z.json().default(""),
        useVault: z.enum(yesNo).default("no"),
      }),
      fields: [
        {
          kind: "text",
          name: "url",
          label: "URL",
          placeholder: "https://example.com",
          help: "The website the agent starts on.",
        },
        {
          kind: "textarea",
          name: "goal",
          label: "Goal",
          rows: 4,
          placeholder: "Find the pricing page and return every plan with its monthly price.",
          help: "What the agent should do, in plain words. Say what to return.",
        },
        {
          kind: "code",
          language: "json",
          name: "outputSchema",
          label: "Output schema",
          placeholder:
            '{ "type": "object", "properties": { "plan": { "type": "string" }, "price": { "type": "number" } } }',
          help: "Optional. A JSON Schema the result must match, so every run returns the same shape.",
        },
        {
          kind: "select",
          name: "browserProfile",
          label: "Browser",
          options: [
            { value: "lite", label: "Standard" },
            { value: "stealth", label: "Stealth, for sites that block bots" },
          ],
        },
        {
          kind: "select",
          name: "mode",
          label: "Mode",
          help: "Strict gives up as soon as something goes wrong, which suits tests.",
          options: [
            { value: "default", label: "Default" },
            { value: "strict", label: "Strict" },
          ],
        },
        {
          kind: "text",
          name: "maxSteps",
          label: "Most steps",
          placeholder: "150",
          help: `Optional. From 1 to ${maxSteps}. 150 when empty.`,
        },
        {
          kind: "text",
          name: "timeoutSeconds",
          label: "Timeout in seconds",
          help: `How long the agent may run. Up to ${maxAgentSeconds} seconds. The node waits at most ${maxRunWaitMs / 60_000} minutes, and reports the run ID when the agent takes longer.`,
        },
        {
          kind: "text",
          name: "proxyCountry",
          label: "Proxy country",
          placeholder: "US",
          help: "Optional. A two-letter code to browse from that country through a proxy.",
        },
        {
          kind: "select",
          name: "useProfile",
          label: "Use a saved browser profile",
          help: "Reuses the sign-ins saved in a TinyFish browser profile.",
          options: yesNoOptions,
        },
        {
          kind: "text",
          name: "profileId",
          label: "Profile ID",
          placeholder: "prof_abc123",
          help: "Optional. Empty uses your default profile.",
          showWhen: { field: "useProfile", equals: ["yes"] },
        },
        {
          kind: "select",
          name: "useVault",
          label: "Use vault credentials",
          help: "Lets the agent log in with credentials from your connected password manager.",
          options: yesNoOptions,
        },
      ],
      validate: (config) => {
        if (isBlank(config.url)) return "Enter a URL.";
        return isBlank(config.goal) ? "Enter a goal." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const steps = integerOptionOf(config.maxSteps, {
          label: "Most steps",
          min: 1,
          max: maxSteps,
        });
        const timeoutSeconds =
          integerOptionOf(config.timeoutSeconds, {
            label: "Timeout in seconds",
            min: 1,
            max: maxAgentSeconds,
          }) ?? defaultAgentSeconds;
        const country = countryOf(config.proxyCountry);
        const schema = schemaOf(config.outputSchema);
        const profileId = config.useProfile === "yes" ? optionalTextOf(config.profileId) : null;
        const started = await callTinyfish({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${agentBase}/automation/run-async`,
            json: {
              url: urlOf(config.url),
              goal: requireText(config.goal, "Enter a goal."),
              browser_profile: config.browserProfile,
              api_integration: "chainos",
              agent_config: {
                mode: config.mode,
                max_duration_seconds: timeoutSeconds,
                ...(steps !== null ? { max_steps: steps } : {}),
              },
              ...(country ? { proxy_config: { enabled: true, country_code: country } } : {}),
              ...(schema ? { output_schema: schema } : {}),
              ...(config.useProfile === "yes" ? { use_profile: true } : {}),
              ...(profileId ? { profile_id: profileId } : {}),
              ...(config.useVault === "yes" ? { use_vault: true } : {}),
            },
            timeoutMs: startTimeoutMs,
          },
        });
        const runId = stringOf(started.run_id);
        if (!runId) {
          const problem = isRecord(started.error) ? stringOf(started.error.message) : null;
          throw new Error(`TinyFish did not start the run.${problem ? ` ${problem}` : ""}`);
        }
        try {
          const run = await waitForRun({
            http,
            values: installed,
            signal,
            runId,
            waitMs: Math.min(httpTimeoutOf(timeoutSeconds), maxRunWaitMs),
          });
          return { output: finishedRunOf(run) };
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          throw new Error(`${error.message} TinyFish run ID: ${runId}.`, { cause: error });
        }
      },
    },
    search: {
      label: "Search",
      description: "Search the web, news or research papers, and optionally read each result.",
      keyPrefix: "search",
      install: "api_key",
      docs: {
        result:
          "{ query, page, count, results }. Each result is { position, title, url, snippet, siteName, date, publisher, authors, year, content, contentError }. content is filled only when Read the pages is on.",
      },
      output: searchOutput,
      sample: tinyfishSamples.search,
      config: z.object({
        query: z.json().default(""),
        type: z.enum(searchTypes).default("web"),
        location: z.json().default(""),
        language: z.json().default(""),
        includeDomains: z.json().default(""),
        excludeDomains: z.json().default(""),
        recencyMinutes: z.json().default(""),
        afterDate: z.json().default(""),
        beforeDate: z.json().default(""),
        page: z.json().default(""),
        readPages: z.enum(yesNo).default("no"),
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Query",
          placeholder: "best open source workflow tools",
          help: `Up to ${maxQueryLength} characters.`,
        },
        {
          kind: "select",
          name: "type",
          label: "Search in",
          options: [
            { value: "web", label: "The web" },
            { value: "news", label: "News" },
            { value: "research_paper", label: "Research papers" },
          ],
        },
        {
          kind: "text",
          name: "location",
          label: "Country",
          placeholder: "US",
          help: "Optional. A two-letter country code for local results.",
        },
        {
          kind: "text",
          name: "language",
          label: "Language",
          placeholder: "en",
          help: "Optional. A language code such as en or de.",
        },
        {
          kind: "text",
          name: "includeDomains",
          label: "Only these sites",
          placeholder: "github.com, arxiv.org",
          help: "Optional. Domains to keep, separated by commas.",
        },
        {
          kind: "text",
          name: "excludeDomains",
          label: "Leave out these sites",
          placeholder: "pinterest.com",
          help: "Optional. Domains to drop, separated by commas.",
        },
        {
          kind: "text",
          name: "recencyMinutes",
          label: "From the past, in minutes",
          placeholder: "1440",
          help: "Optional. Only results this recent. Cannot be combined with the dates.",
        },
        {
          kind: "text",
          name: "afterDate",
          label: "After",
          placeholder: "2026-06-01",
          help: "Optional. A date such as 2026-06-01.",
        },
        {
          kind: "text",
          name: "beforeDate",
          label: "Before",
          placeholder: "2026-06-30",
          help: "Optional. A date such as 2026-06-30.",
        },
        {
          kind: "text",
          name: "page",
          label: "Page",
          placeholder: "0",
          help: `Optional. From 0 to ${maxSearchPage}, for results past the first page.`,
        },
        {
          kind: "select",
          name: "readPages",
          label: "Read the pages",
          help: "Also reads each result as Markdown.",
          options: yesNoOptions,
        },
      ],
      validate: (config) => (isBlank(config.query) ? "Enter a query." : null),
      run: async ({ config, installed, http, signal }) => {
        const query = requireText(config.query, "Enter a query.");
        if (query.length > maxQueryLength) {
          throw new Error(`The query can be at most ${maxQueryLength} characters.`);
        }
        const recency = integerOptionOf(config.recencyMinutes, {
          label: "From the past, in minutes",
          min: 1,
          max: maxRecencyMinutes,
        });
        const afterDate = datePartOf(config.afterDate, "After");
        const beforeDate = datePartOf(config.beforeDate, "Before");
        if (recency !== null && (afterDate || beforeDate)) {
          throw new Error("Use either From the past or the dates, not both.");
        }
        const page = integerOptionOf(config.page, { label: "Page", min: 0, max: maxSearchPage });
        const location = countryOf(config.location);
        const language = optionalTextOf(config.language)?.toLowerCase() ?? null;
        const include = listOptionOf(config.includeDomains);
        const exclude = listOptionOf(config.excludeDomains);
        const params: Record<string, string> = {
          query,
          ...(config.type !== "web" ? { domain_type: config.type } : {}),
          ...(location ? { location } : {}),
          ...(language ? { language } : {}),
          ...(include.length > 0 ? { include_domains: include.join(",") } : {}),
          ...(exclude.length > 0 ? { exclude_domains: exclude.join(",") } : {}),
          ...(recency !== null ? { recency_minutes: String(recency) } : {}),
          ...(afterDate ? { after_date: afterDate } : {}),
          ...(beforeDate ? { before_date: beforeDate } : {}),
          ...(page !== null ? { page: String(page) } : {}),
          ...(config.readPages === "yes" ? { fetch: "{}" } : {}),
        };
        const body = await callTinyfish({
          http,
          values: installed,
          signal,
          request: {
            url: searchBase,
            query: params,
            timeoutMs: config.readPages === "yes" ? fetchTimeoutMs : searchTimeoutMs,
          },
        });
        const results = listOf(body.results).map(searchResultOf);
        return {
          output: {
            query: stringOf(body.query) ?? query,
            page: numberOf(body.page) ?? page ?? 0,
            count: results.length,
            results,
          },
        };
      },
    },
    fetch: {
      label: "Fetch Pages",
      description: "Read up to 10 web pages as Markdown, HTML or JSON.",
      keyPrefix: "fetch",
      install: "api_key",
      docs: {
        result:
          "{ pages, errors }. Each page is { url, finalUrl, title, description, language, author, publishedDate, text, links, imageLinks }. Pages that could not be read are listed in errors as { url, error, status } and do not stop the workflow.",
      },
      output: fetchOutput,
      sample: tinyfishSamples.fetch,
      config: z.object({
        urls: z.json().default(""),
        format: z.enum(fetchFormats).default("markdown"),
        links: z.enum(yesNo).default("no"),
        imageLinks: z.enum(yesNo).default("no"),
      }),
      fields: [
        {
          kind: "textarea",
          name: "urls",
          label: "URLs",
          rows: 3,
          placeholder: "https://example.com/pricing",
          help: `Up to ${maxFetchUrls}, one per line or separated by commas. A list from an earlier node works too.`,
        },
        {
          kind: "select",
          name: "format",
          label: "Format",
          options: [
            { value: "markdown", label: "Markdown" },
            { value: "html", label: "HTML" },
            { value: "json", label: "JSON document tree" },
          ],
        },
        {
          kind: "select",
          name: "links",
          label: "List the links",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "imageLinks",
          label: "List the images",
          options: yesNoOptions,
        },
      ],
      validate: (config) => (isBlank(config.urls) ? "Enter a URL." : null),
      run: async ({ config, installed, http, signal }) => {
        const urls = [...new Set(urlListOf(config.urls).map((url) => urlOf(url)))];
        if (urls.length === 0) throw new Error("Enter a URL.");
        if (urls.length > maxFetchUrls) {
          throw new Error(
            `TinyFish reads at most ${maxFetchUrls} pages at once, and this has ${urls.length}.`,
          );
        }
        const body = await callTinyfish({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: fetchBase,
            json: {
              urls,
              format: config.format,
              ...(config.links === "yes" ? { links: true } : {}),
              ...(config.imageLinks === "yes" ? { image_links: true } : {}),
            },
            timeoutMs: fetchTimeoutMs,
          },
        });
        return {
          output: {
            pages: listOf(body.results).map(pageOf),
            errors: listOf(body.errors).map(fetchErrorOf),
          },
        };
      },
    },
  },
});
