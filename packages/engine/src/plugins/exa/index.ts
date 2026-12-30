import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { blankAsUnset } from "../blank-as-unset.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp } from "../contract.ts";
import {
  agentRunsBase,
  apiBase,
  callExa,
  failureOf,
  headersOf,
  httpTimeoutOf,
  isAgentRunning,
  isRecord,
  listOf,
  maxTimeoutSeconds,
  maxWaitSeconds,
  keepingId,
  numberOf,
  readAgentRun,
  readTimeoutMs,
  readWebset,
  stringOf,
  websetsBase,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  answerModes,
  answerOptions,
  answerSchemaOf,
  contentsOf,
  countryOf,
  dateOf,
  idOf,
  isBlank,
  linesOf,
  listOptionOf,
  missingSchema,
  numberOptionOf,
  optionalTextOf,
  readField,
  readModes,
  recordsOf,
  requireText,
  schemaOf,
  summaryQueryField,
  urlListOf,
} from "./input.ts";
import {
  agentRunOutput,
  answerOutput,
  contentsOutput,
  deletedWebsetOutput,
  searchOutput,
  websetEnrichmentOutput,
  websetItemsOutput,
} from "./outputs.ts";
import { exaSamples } from "./samples.ts";
import { exaSetup } from "./setup.ts";
import { groundingOf, rows, searchResultOf, strings } from "./shape.ts";
import { exaTriggers } from "./triggers.ts";
import { websetItemOf, websetOf, websetOutput, websetSummaryOutput } from "./websets.ts";

const maxSearchResults = 100;
const maxContentUrls = 100;
const maxSubpages = 100;
const maxSearchCharacters = 1_000_000;
const maxContentCharacters = 5_000_000;
const maxCacheHours = 720;
const maxLivecrawlSeconds = 90;
const defaultLivecrawlSeconds = 10;
const defaultWaitSeconds = 300;
const maxBudgetDollars = 100;
const maxWebsetCount = 10_000;
const maxCriteria = 5;
const maxCriterionLength = 1000;
const maxExternalIdLength = 300;
const maxEnrichmentOptions = 150;
const itemsPerPage = 100;
const maxListedItems = 1000;
const writeTimeoutMs = 60_000;

const yesNo = ["no", "yes"] as const;
const searchTypes = ["auto", "lite", "deep-lite", "deep"] as const;
const answerModels = ["exa", "exa-fast", "exa-pro", "exa-research"] as const;
const efforts = ["auto", "minimal", "low", "medium", "high", "xhigh"] as const;
const entities = ["auto", "company", "person", "article", "research_paper", "custom"] as const;
const enrichmentFormats = [
  "auto",
  "text",
  "date",
  "number",
  "options",
  "email",
  "phone",
  "url",
] as const;
const lineFormats = ["text", "date", "number", "email", "phone", "url"];

const searchTimeoutsMs: Record<(typeof searchTypes)[number], number> = {
  auto: 60_000,
  lite: 15_000,
  "deep-lite": 90_000,
  deep: 120_000,
};

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

const waitConfig = blankAsUnset(
  z.coerce.number().min(1).max(maxWaitSeconds).default(defaultWaitSeconds),
);

function waitFields(what: string, help: string | null, getter: string): FieldSpec[] {
  return [
    {
      kind: "select",
      name: "wait",
      label: `Wait for the ${what} to finish`,
      ...(help ? { help } : {}),
      options: yesNoOptions,
    },
    {
      kind: "text",
      name: "waitSeconds",
      label: "Wait up to, in seconds",
      placeholder: String(defaultWaitSeconds),
      help: `Up to ${maxWaitSeconds} seconds. When the ${what} takes longer the node returns with finished set to false, and ${getter} can pick it up later.`,
      showWhen: { field: "wait", equals: ["yes"] },
    },
  ];
}

const runIdField: FieldSpec = {
  kind: "text",
  name: "runId",
  label: "Run ID",
  placeholder: "{{ nodes.agent_1.id }}",
  help: "The id from a Run Agent node.",
};

const websetIdField: FieldSpec = {
  kind: "text",
  name: "websetId",
  label: "Webset ID",
  placeholder: "{{ nodes.webset_1.id }}",
  help: "The id from a Create Webset node, or the external ID you gave the webset.",
};

const websetOnlyIdField: FieldSpec = {
  ...websetIdField,
  help: "The id from a Create Webset node. The external ID does not work here.",
};

const liteProblem =
  "Fastest reads only Exa's cache, so it cannot write summaries, write from the results or use Accept a cached copy up to. Pick another search type, or turn those off.";

const maxAgeField: FieldSpec = {
  kind: "text",
  name: "maxAgeHours",
  label: "Accept a cached copy up to, in hours",
  placeholder: "24",
  help: `Optional. Exa reads the page again when its copy is older than this. 0 always reads the page live, and -1 uses only the cache. Empty accepts a copy of any age. Up to ${maxCacheHours}.`,
};

function costOf(body: JsonRecord) {
  return isRecord(body.costDollars) ? numberOf(body.costDollars.total) : null;
}

function maxAgeOf(value: JsonValue | undefined) {
  return numberOptionOf(value, {
    label: "Accept a cached copy up to",
    min: -1,
    max: maxCacheHours,
    integer: true,
  });
}

function parsedSummaryOf(value: JsonValue | undefined): JsonValue {
  const summary = stringOf(value);
  if (summary === null) return null;
  try {
    return JSON.parse(summary) as JsonValue;
  } catch {
    return summary;
  }
}

function liteProblemOf(config: Record<string, JsonValue>) {
  if (config.type !== "lite") return null;
  const uncached = !isBlank(config.maxAgeHours) && config.contents !== "none";
  const answers = config.answerFrom !== undefined && config.answerFrom !== "none";
  return config.contents === "summary" || answers || uncached ? liteProblem : null;
}

function searchContentsOf(config: {
  contents: (typeof readModes)[number];
  maxCharacters: JsonValue;
  summaryQuery: JsonValue;
  maxAgeHours: JsonValue;
}): JsonRecord {
  if (config.contents === "none") return contentsOf("none", null, null);
  const maxCharacters = numberOptionOf(config.maxCharacters, {
    label: "Most characters",
    min: 1,
    max: maxSearchCharacters,
    integer: true,
  });
  const maxAgeHours = maxAgeOf(config.maxAgeHours);
  return {
    ...contentsOf(config.contents, maxCharacters, config.summaryQuery),
    ...(maxAgeHours !== null ? { maxAgeHours } : {}),
  };
}

function agentRunOf(run: JsonRecord) {
  const output = isRecord(run.output) ? run.output : {};
  const error = isRecord(run.error) ? run.error : {};
  const usage = isRecord(run.usage) ? run.usage : {};
  const status = stringOf(run.status) ?? "queued";
  return {
    id: stringOf(run.id) ?? "",
    status,
    finished: !isAgentRunning({ status }),
    stopReason: stringOf(run.stopReason),
    text: stringOf(output.text),
    data: output.structured ?? null,
    grounding: groundingOf(output.grounding),
    error: stringOf(error.message) ?? stringOf(error.code),
    costDollars: costOf(run),
    usage: {
      agentComputeUnits: numberOf(usage.agentComputeUnits),
      searches: numberOf(usage.searches),
      emails: numberOf(usage.emails),
      phoneNumbers: numberOf(usage.phoneNumbers),
    },
    createdAt: stringOf(run.createdAt),
    completedAt: stringOf(run.completedAt),
  };
}

function waitedRunOf(run: JsonRecord) {
  const shaped = agentRunOf(run);
  if (shaped.status === "failed") {
    throw new Error(
      `Exa could not finish the agent run ${shaped.id}${shaped.error ? `: ${shaped.error}` : "."}`,
    );
  }
  return shaped;
}

function websetWithItemsOf(webset: JsonRecord) {
  const items = listOf(webset.items).map((item) => websetItemOf(item, webset.enrichments));
  return { ...websetOf(webset), count: items.length, items };
}

function websetUrlOf(id: string, path = "") {
  return `${websetsBase}/websets/${encodeURIComponent(id)}${path}`;
}

function entityOf(config: {
  entity: (typeof entities)[number];
  customEntity: JsonValue;
}): JsonRecord | null {
  if (config.entity === "auto") return null;
  if (config.entity !== "custom") return { type: config.entity };
  const description = requireText(config.customEntity, "Describe the kind of result to find.");
  if (description.length < 2 || description.length > 200) {
    throw new Error("The kind of result must be from 2 to 200 characters.");
  }
  return { type: "custom", description };
}

function criteriaOf(value: JsonValue | undefined) {
  const lines = linesOf(value);
  if (lines.length > maxCriteria) throw new Error(`Enter at most ${maxCriteria} criteria.`);
  if (lines.some((line) => line.length > maxCriterionLength)) {
    throw new Error(`Each criterion must be at most ${maxCriterionLength} characters.`);
  }
  return lines.map((description) => ({ description }));
}

function enrichmentOf(line: string): JsonRecord {
  const match = /^([a-z]+)\s*:\s*(.+)$/i.exec(line);
  const format = match?.[1]?.toLowerCase() ?? "";
  const description = match?.[2]?.trim() ?? "";
  return lineFormats.includes(format) && description
    ? { description, format }
    : { description: line };
}

function enrichmentOptionsOf(value: JsonValue | undefined) {
  const options = linesOf(value);
  if (options.length === 0) throw new Error("Enter the options to pick from, one per line.");
  if (options.length > maxEnrichmentOptions) {
    throw new Error(`Enter at most ${maxEnrichmentOptions} options.`);
  }
  return options.map((label) => ({ label }));
}

async function connectionMessage(http: PluginHttp, values: InstallValues) {
  const response = await http.request({
    url: `${apiBase}/monitors?limit=1`,
    headers: headersOf(values),
    failOnErrorStatus: false,
  });
  if (response.status < 400 || response.status === 403) return "Connected to Exa.";
  throw new Error(failureOf(response.status, response.body));
}

export const exaPlugin = definePlugin({
  id: "exa",
  name: "Exa",
  description: "Search the web, read pages and get answers with sources, using Exa.",
  icon: "Globe",
  hosts: ["api.exa.ai"],
  http: { maxTimeoutMs: httpTimeoutOf(maxTimeoutSeconds) },
  installs: {
    api_key: {
      httpAuth: ({ values }) => ({ headers: headersOf(values) }),
      label: "Exa API key",
      description:
        "Search the web, read pages and get answers with sources. Billed to your Exa account.",
      setupGuide: "/plugins/exa/#set-up",
      setup: exaSetup,
      fields: [{ kind: "secret", name: "apiKey", label: "API key" }],
      test: ({ values, http }) => connectionMessage(http, values),
    },
  },
  triggers: exaTriggers,
  actions: {
    search: {
      label: "Search",
      description: "Search the web by meaning, and read or summarize each result.",
      keyPrefix: "search",
      install: "api_key",
      docs: {
        result:
          "{ count, results, output, grounding, searchTimeMs, costDollars, requestId }. Each result is { title, url, id, publishedDate, author, image, favicon, text, highlights, summary }, and only what Read each result asked for is filled. output is what Exa wrote from the results when Write from the results is on, a short text or data shaped like the schema, and grounding lists its sources. costDollars is Exa's estimate in US dollars.",
      },
      output: searchOutput,
      sample: exaSamples.search,
      config: z.object({
        query: z.json().default(""),
        type: z.enum(searchTypes).default("auto"),
        numResults: z.json().default("10"),
        includeDomains: z.json().default(""),
        excludeDomains: z.json().default(""),
        startPublishedDate: z.json().default(""),
        endPublishedDate: z.json().default(""),
        contents: z.enum(readModes).default("highlights"),
        maxCharacters: z.json().default(""),
        summaryQuery: z.json().default(""),
        maxAgeHours: z.json().default(""),
        country: z.json().default(""),
        answerFrom: z.enum(answerModes).default("none"),
        outputSchema: z.json().default(""),
        safeSearch: z.enum(yesNo).default("no"),
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Query",
          placeholder: "startups building open source workflow tools",
          help: "Describe what you are looking for in plain words. Exa searches by meaning, not only by keywords.",
        },
        {
          kind: "select",
          name: "type",
          label: "Search type",
          help: "Deeper types search more and take longer. Fastest reads only Exa's cache, so it cannot summarize, write from the results or use Accept a cached copy up to.",
          options: [
            { value: "auto", label: "Balanced, about a second" },
            { value: "lite", label: "Fastest, under a second" },
            { value: "deep-lite", label: "Deeper, a few seconds" },
            { value: "deep", label: "Deepest, up to 15 seconds" },
          ],
        },
        {
          kind: "text",
          name: "numResults",
          label: "Most results",
          placeholder: "10",
          help: `From 1 to ${maxSearchResults}.`,
        },
        {
          kind: "textarea",
          name: "includeDomains",
          label: "Only these sites",
          rows: 2,
          placeholder: "github.com, news.ycombinator.com",
          help: "Optional. Domains to keep, separated by commas or one per line.",
        },
        {
          kind: "textarea",
          name: "excludeDomains",
          label: "Leave out these sites",
          rows: 2,
          placeholder: "pinterest.com",
          help: "Optional. Domains to drop, separated by commas or one per line.",
        },
        {
          kind: "text",
          name: "startPublishedDate",
          label: "Published after",
          placeholder: "2026-01-31",
          help: "Optional. A date, or an ISO date and time.",
        },
        {
          kind: "text",
          name: "endPublishedDate",
          label: "Published before",
          placeholder: "2026-12-31",
          help: "Optional. A date, or an ISO date and time.",
        },
        readField,
        {
          kind: "text",
          name: "maxCharacters",
          label: "Most characters",
          placeholder: "No limit",
          help: `Optional. Cuts the passages or the text of each page to this length. Up to ${maxSearchCharacters.toLocaleString("en-US")}.`,
          showWhen: { field: "contents", equals: ["highlights", "text"] },
        },
        summaryQueryField,
        {
          ...maxAgeField,
          showWhen: { field: "contents", equals: ["highlights", "text", "summary"] },
        },
        {
          kind: "text",
          name: "country",
          label: "Country",
          placeholder: "US",
          help: "Optional. A two-letter country code, so results suit someone there.",
        },
        {
          kind: "select",
          name: "answerFrom",
          label: "Write from the results",
          help: "Exa can also write from what it found, such as an answer to the query. It adds a couple of seconds.",
          options: [{ value: "none", label: "No" }, ...answerOptions],
        },
        {
          kind: "code",
          name: "outputSchema",
          label: "Schema",
          language: "json",
          placeholder:
            '{ "type": "object", "properties": { "companies": { "type": "array", "items": { "type": "string" } } } }',
          help: "A JSON Schema for the answer. Exa allows at most 10 properties in all and 2 levels of nesting, and every array needs items.",
          showWhen: { field: "answerFrom", equals: ["data"] },
        },
        {
          kind: "select",
          name: "safeSearch",
          label: "Safe search",
          help: "Leaves out unsafe content.",
          options: yesNoOptions,
        },
      ],
      validate: (config) => {
        if (isBlank(config.query)) return "Enter what to search for.";
        if (config.answerFrom === "data" && isBlank(config.outputSchema)) return missingSchema;
        return liteProblemOf(config);
      },
      run: async ({ config, installed, http, signal }) => {
        const query = requireText(config.query, "Enter what to search for.");
        const problem = liteProblemOf(config);
        if (problem) throw new Error(problem);
        const numResults =
          numberOptionOf(config.numResults, {
            label: "Most results",
            min: 1,
            max: maxSearchResults,
            integer: true,
          }) ?? 10;
        const includeDomains = listOptionOf(config.includeDomains);
        const excludeDomains = listOptionOf(config.excludeDomains);
        const startPublishedDate = dateOf(config.startPublishedDate, "Published after");
        const endPublishedDate = dateOf(config.endPublishedDate, "Published before");
        const country = countryOf(config.country);
        const contents = searchContentsOf(config);
        const outputSchema = answerSchemaOf(config.answerFrom, config.outputSchema);
        const body = await callExa({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${apiBase}/search`,
            json: {
              query,
              type: config.type,
              numResults,
              ...(includeDomains.length > 0 ? { includeDomains } : {}),
              ...(excludeDomains.length > 0 ? { excludeDomains } : {}),
              ...(startPublishedDate ? { startPublishedDate } : {}),
              ...(endPublishedDate ? { endPublishedDate } : {}),
              ...(country ? { userLocation: country } : {}),
              ...(config.safeSearch === "yes" ? { moderation: true } : {}),
              contents,
              ...(outputSchema ? { outputSchema } : {}),
            },
            timeoutMs: searchTimeoutsMs[config.type],
          },
        });
        const results = rows(body.results).map((item) => searchResultOf(item));
        const output = isRecord(body.output) ? body.output : null;
        return {
          output: {
            count: results.length,
            results,
            output: output?.content ?? null,
            grounding: groundingOf(output?.grounding),
            searchTimeMs: numberOf(body.searchTime),
            costDollars: costOf(body),
            requestId: stringOf(body.requestId),
          },
        };
      },
    },
    get_contents: {
      label: "Get Contents",
      description: "Read web pages as clean text, matching passages or summaries.",
      keyPrefix: "contents",
      install: "api_key",
      docs: {
        result:
          "{ count, results, failed, costDollars, requestId }. Each result is { title, url, id, publishedDate, author, image, favicon, text, highlights, summary }, and only what was asked for is filled. summary is data when a summary schema was given. A URL that Exa could not read does not stop the node: it is listed in failed as { url, error, httpStatus }.",
      },
      output: contentsOutput,
      sample: exaSamples.get_contents,
      config: z.object({
        urls: z.json().default(""),
        text: z.enum(yesNo).default("yes"),
        maxCharacters: z.json().default(""),
        highlights: z.enum(yesNo).default("no"),
        highlightsQuery: z.json().default(""),
        summary: z.enum(yesNo).default("no"),
        summaryQuery: z.json().default(""),
        summarySchema: z.json().default(""),
        maxAgeHours: z.json().default(""),
        livecrawlTimeoutSeconds: z.json().default(""),
        subpages: z.json().default(""),
        subpageTarget: z.json().default(""),
      }),
      fields: [
        {
          kind: "textarea",
          name: "urls",
          label: "URLs",
          rows: 3,
          placeholder: "https://example.com/pricing\nhttps://example.com/about",
          help: `One per line, or separated by a comma and a space, up to ${maxContentUrls}.`,
        },
        {
          kind: "select",
          name: "text",
          label: "Read the full text",
          options: yesNoOptions,
        },
        {
          kind: "text",
          name: "maxCharacters",
          label: "Most characters",
          placeholder: "No limit",
          help: `Optional. Cuts the text of each page to this length. Up to ${maxContentCharacters.toLocaleString("en-US")}.`,
          showWhen: { field: "text", equals: ["yes"] },
        },
        {
          kind: "select",
          name: "highlights",
          label: "Pick out the best passages",
          options: yesNoOptions,
        },
        {
          kind: "text",
          name: "highlightsQuery",
          label: "Passages about",
          placeholder: "pricing and plans",
          help: "Optional. What the passages should be about.",
          showWhen: { field: "highlights", equals: ["yes"] },
        },
        {
          kind: "select",
          name: "summary",
          label: "Write a summary",
          options: yesNoOptions,
        },
        {
          kind: "text",
          name: "summaryQuery",
          label: "Summary question",
          placeholder: "What does this company sell?",
          help: "Optional. What the summary should focus on.",
          showWhen: { field: "summary", equals: ["yes"] },
        },
        {
          kind: "code",
          name: "summarySchema",
          label: "Summary schema",
          language: "json",
          placeholder:
            '{ "type": "object", "properties": { "product": { "type": "string" } }, "required": ["product"] }',
          help: "Optional. A JSON Schema, so each summary comes back as data with these fields.",
          showWhen: { field: "summary", equals: ["yes"] },
        },
        maxAgeField,
        {
          kind: "text",
          name: "livecrawlTimeoutSeconds",
          label: "Live read timeout, in seconds",
          placeholder: String(defaultLivecrawlSeconds),
          help: `Optional. How long Exa may spend reading a page live before it gives up. Up to ${maxLivecrawlSeconds}.`,
        },
        {
          kind: "text",
          name: "subpages",
          label: "Also read linked pages",
          placeholder: "0",
          help: `Optional. How many pages linked from each URL to read too. Exa reads at most ${maxSubpages} linked pages in one request, counting every URL, so keep this times the number of URLs within ${maxSubpages}.`,
        },
        {
          kind: "text",
          name: "subpageTarget",
          label: "Linked pages about",
          placeholder: "pricing, docs",
          help: "Optional. Words that pick which linked pages to read, separated by commas.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.urls)) return "Enter at least one URL.";
        const reads = [config.text, config.highlights, config.summary];
        return reads.includes("yes") ? null : "Choose at least one thing to read.";
      },
      run: async ({ config, installed, http, signal }) => {
        const urls = urlListOf(config.urls, maxContentUrls);
        if (config.text === "no" && config.highlights === "no" && config.summary === "no") {
          throw new Error("Choose at least one thing to read.");
        }
        const maxCharacters = numberOptionOf(config.maxCharacters, {
          label: "Most characters",
          min: 1,
          max: maxContentCharacters,
          integer: true,
        });
        const highlightsQuery = optionalTextOf(config.highlightsQuery);
        const summaryQuery = optionalTextOf(config.summaryQuery);
        const summarySchema =
          config.summary === "yes" ? schemaOf(config.summarySchema, "summary schema") : null;
        const maxAgeHours = maxAgeOf(config.maxAgeHours);
        const livecrawlSeconds = numberOptionOf(config.livecrawlTimeoutSeconds, {
          label: "Live read timeout",
          min: 1,
          max: maxLivecrawlSeconds,
        });
        const subpages = numberOptionOf(config.subpages, {
          label: "Also read linked pages",
          min: 0,
          max: maxSubpages,
          integer: true,
        });
        const subpageTarget = listOptionOf(config.subpageTarget);
        const highlights = highlightsQuery ? { query: highlightsQuery } : true;
        const summary: JsonRecord = {
          ...(summaryQuery ? { query: summaryQuery } : {}),
          ...(summarySchema ? { schema: summarySchema } : {}),
        };
        const body = await callExa({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${apiBase}/contents`,
            json: {
              urls,
              ...(config.text === "yes" ? { text: maxCharacters ? { maxCharacters } : true } : {}),
              ...(config.highlights === "yes" ? { highlights } : {}),
              ...(config.summary === "yes" ? { summary } : {}),
              ...(maxAgeHours !== null ? { maxAgeHours } : {}),
              ...(livecrawlSeconds !== null
                ? { livecrawlTimeout: Math.round(livecrawlSeconds * 1000) }
                : {}),
              ...(subpages ? { subpages } : {}),
              ...(subpageTarget.length > 0 ? { subpageTarget } : {}),
            },
            timeoutMs: httpTimeoutOf(
              (livecrawlSeconds ?? defaultLivecrawlSeconds) + (subpages ? 110 : 50),
            ),
          },
        });
        const results = rows(body.results).map((item) =>
          searchResultOf(
            item,
            summarySchema ? parsedSummaryOf(item.summary) : stringOf(item.summary),
          ),
        );
        const failed = rows(body.statuses)
          .filter((status) => status.status === "error")
          .map((status) => {
            const error = isRecord(status.error) ? status.error : {};
            return {
              url: stringOf(status.id) ?? "",
              error: stringOf(error.tag),
              httpStatus: numberOf(error.httpStatusCode),
            };
          });
        return {
          output: {
            count: results.length,
            results,
            failed,
            costDollars: costOf(body),
            requestId: stringOf(body.requestId),
          },
        };
      },
    },
    answer: {
      label: "Answer",
      description: "Get an answer to a question, written from a web search, with its sources.",
      keyPrefix: "answer",
      install: "api_key",
      docs: {
        result:
          "{ answer, citations, costDollars, requestId }. answer is text, or data shaped like the schema when one was given. Each citation is { title, url, publishedDate, author, text }, and text is filled only when Include source text is on.",
      },
      output: answerOutput,
      sample: exaSamples.answer,
      config: z.object({
        query: z.json().default(""),
        model: z.enum(answerModels).default("exa"),
        systemPrompt: z.json().default(""),
        outputSchema: z.json().default(""),
        includeText: z.enum(yesNo).default("no"),
      }),
      fields: [
        {
          kind: "textarea",
          name: "query",
          label: "Question",
          rows: 2,
          placeholder: "What is the latest stable version of Node.js?",
        },
        {
          kind: "select",
          name: "model",
          label: "Model",
          options: [
            { value: "exa", label: "Exa" },
            { value: "exa-fast", label: "Exa Fast" },
            { value: "exa-pro", label: "Exa Pro" },
            { value: "exa-research", label: "Exa Research" },
          ],
        },
        {
          kind: "textarea",
          name: "systemPrompt",
          label: "Instructions",
          rows: 2,
          placeholder: "Answer in one sentence.",
          help: "Optional. How the answer should be written.",
        },
        {
          kind: "code",
          name: "outputSchema",
          label: "Schema",
          language: "json",
          placeholder:
            '{ "type": "object", "properties": { "version": { "type": "string" } }, "required": ["version"] }',
          help: "Optional. A JSON Schema, so the answer comes back as data with these fields.",
        },
        {
          kind: "select",
          name: "includeText",
          label: "Include source text",
          help: "Adds the text of each source to its citation.",
          options: yesNoOptions,
        },
      ],
      validate: (config) => (isBlank(config.query) ? "Enter a question." : null),
      run: async ({ config, installed, http, signal }) => {
        const query = requireText(config.query, "Enter a question.");
        const systemPrompt = optionalTextOf(config.systemPrompt);
        const outputSchema = schemaOf(config.outputSchema);
        const body = await callExa({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: `${apiBase}/answer`,
            json: {
              query,
              model: config.model,
              ...(systemPrompt ? { systemPrompt } : {}),
              ...(outputSchema ? { outputSchema } : {}),
              ...(config.includeText === "yes" ? { text: true } : {}),
            },
            timeoutMs: config.model === "exa-research" ? httpTimeoutOf(maxTimeoutSeconds) : 120_000,
          },
        });
        if (body.answer === undefined || body.answer === null) {
          throw new Error("Exa did not return an answer.");
        }
        return {
          output: {
            answer: body.answer,
            citations: rows(body.citations).map((item) => ({
              title: stringOf(item.title),
              url: stringOf(item.url) ?? "",
              publishedDate: stringOf(item.publishedDate),
              author: stringOf(item.author),
              text: stringOf(item.text),
            })),
            costDollars: costOf(body),
            requestId: stringOf(body.requestId),
          },
        };
      },
    },
    run_agent: {
      label: "Run Agent",
      description:
        "Give Exa's research agent a task, such as building a list or enriching records, and get its findings with sources.",
      keyPrefix: "agent",
      install: "api_key",
      docs: {
        result:
          "{ id, status, finished, stopReason, text, data, grounding, error, costDollars, usage, createdAt, completedAt }. text is what the agent wrote, and data is shaped like the schema when one was given. When finished is false the run is still going, and Get Agent Run reads it later with the id. A run that fails stops the node when it waited. costDollars is Exa's estimate in US dollars.",
      },
      output: agentRunOutput,
      sample: exaSamples.run_agent,
      config: z.object({
        query: z.json().default(""),
        effort: z.enum(efforts).default("auto"),
        systemPrompt: z.json().default(""),
        outputSchema: z.json().default(""),
        records: z.json().default(""),
        maxCostDollars: z.json().default(""),
        wait: z.enum(yesNo).default("yes"),
        waitSeconds: waitConfig,
      }),
      fields: [
        {
          kind: "textarea",
          name: "query",
          label: "Instructions",
          rows: 3,
          placeholder: "Find 10 open source workflow startups in Berlin, with their websites.",
          help: "What the agent should find out or do, in plain words.",
        },
        {
          kind: "select",
          name: "effort",
          label: "Effort",
          help: "More effort searches more and takes longer, and costs more. Automatic picks for the task and is billed by use, capped by Spend at most.",
          options: [
            { value: "auto", label: "Automatic" },
            { value: "minimal", label: "Minimal" },
            { value: "low", label: "Low" },
            { value: "medium", label: "Medium" },
            { value: "high", label: "High" },
            { value: "xhigh", label: "Extra high" },
          ],
        },
        {
          kind: "textarea",
          name: "systemPrompt",
          label: "System prompt",
          rows: 2,
          placeholder: "Only use official company websites as sources.",
          help: "Optional. Rules the agent should follow.",
        },
        {
          kind: "code",
          name: "outputSchema",
          label: "Schema",
          language: "json",
          placeholder:
            '{ "type": "object", "properties": { "companies": { "type": "array", "items": { "type": "object", "properties": { "name": { "type": "string" }, "website": { "type": "string" } } } } } }',
          help: "Optional. A JSON Schema, so the findings also come back as data with these fields.",
        },
        {
          kind: "code",
          name: "records",
          label: "Records to work on",
          language: "json",
          placeholder: '[{ "company": "Acme", "website": "acme.example" }]',
          help: "Optional. A JSON list of objects for the agent to research or enrich, such as rows from a sheet.",
        },
        {
          kind: "text",
          name: "maxCostDollars",
          label: "Spend at most, in dollars",
          placeholder: "5",
          help: `Optional. From 1 to ${maxBudgetDollars}. Automatic effort stops at $5 when this is empty. For the other efforts it only caps email and phone lookups.`,
        },
        ...waitFields(
          "run",
          "No returns the id right away, for Get Agent Run to read later.",
          "Get Agent Run",
        ),
      ],
      validate: (config) => (isBlank(config.query) ? "Enter instructions for the agent." : null),
      run: async ({ config, installed, http, signal }) => {
        const query = requireText(config.query, "Enter instructions for the agent.");
        const systemPrompt = optionalTextOf(config.systemPrompt);
        const outputSchema = schemaOf(config.outputSchema);
        const data = recordsOf(config.records, "Records to work on");
        const maxCostDollars = numberOptionOf(config.maxCostDollars, {
          label: "Spend at most",
          min: 1,
          max: maxBudgetDollars,
        });
        const started = await callExa({
          http,
          values: installed,
          signal,
          request: {
            method: "POST",
            url: agentRunsBase,
            json: {
              query,
              effort: config.effort,
              ...(systemPrompt ? { systemPrompt } : {}),
              ...(outputSchema ? { outputSchema } : {}),
              ...(data ? { input: { data } } : {}),
              ...(maxCostDollars !== null ? { budget: { maxCostDollars } } : {}),
            },
            timeoutMs: writeTimeoutMs,
          },
        });
        const id = stringOf(started.id);
        if (!id) throw new Error("Exa did not return the ID of the agent run.");
        if (config.wait === "no") return { output: agentRunOf(started) };
        const run = await readAgentRun({
          http,
          values: installed,
          signal,
          id,
          waitMs: config.waitSeconds * 1000,
        }).catch(
          keepingId(
            `The agent run ${id} was started and may still be running. Read it with Get Agent Run instead of starting another one.`,
          ),
        );
        return { output: waitedRunOf(run) };
      },
    },
    get_agent_run: {
      label: "Get Agent Run",
      description: "Check on an agent run and read its findings.",
      keyPrefix: "agent",
      install: "api_key",
      docs: {
        result:
          "{ id, status, finished, stopReason, text, data, grounding, error, costDollars, usage, createdAt, completedAt }. status is queued, running, completed, failed or cancelled. error holds Exa's message when the run failed, and a failed run stops the node only when it waited.",
      },
      output: agentRunOutput,
      sample: exaSamples.get_agent_run,
      config: z.object({
        runId: z.json().default(""),
        wait: z.enum(yesNo).default("no"),
        waitSeconds: waitConfig,
      }),
      fields: [runIdField, ...waitFields("run", null, "another Get Agent Run")],
      validate: (config) => (isBlank(config.runId) ? "Enter a run ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.runId, "run ID");
        const waits = config.wait === "yes";
        const run = await readAgentRun({
          http,
          values: installed,
          signal,
          id,
          waitMs: waits ? config.waitSeconds * 1000 : 0,
        });
        return { output: waits ? waitedRunOf(run) : agentRunOf(run) };
      },
    },
    cancel_agent_run: {
      label: "Cancel Agent Run",
      description: "Stop an agent run that is still going.",
      keyPrefix: "cancel_run",
      install: "api_key",
      docs: {
        result:
          "{ id, status, finished, stopReason, text, data, grounding, error, costDollars, usage, createdAt, completedAt }. status is cancelled, and the run keeps no findings. What it used so far is still billed. A run that was already over comes back as it is.",
      },
      output: agentRunOutput,
      sample: exaSamples.cancel_agent_run,
      config: z.object({ runId: z.json().default("") }),
      fields: [runIdField],
      validate: (config) => (isBlank(config.runId) ? "Enter a run ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.runId, "run ID");
        const run = await callExa({
          http,
          values: installed,
          signal,
          missing: "that agent run",
          request: {
            method: "POST",
            url: `${agentRunsBase}/${encodeURIComponent(id)}/cancel`,
            timeoutMs: writeTimeoutMs,
          },
        });
        return { output: agentRunOf(run) };
      },
    },
    create_webset: {
      label: "Create Webset",
      description:
        "Have Exa find a list of companies, people or pages that match your criteria, and fill in details about each one.",
      keyPrefix: "webset",
      install: "api_key",
      docs: {
        result:
          "{ id, status, finished, title, externalId, metadata, dashboardUrl, searches, enrichments, count, items, createdAt, updatedAt }. Websets often take many minutes, so by default the node returns right away with no items, and Get Webset or List Webset Items reads them later with the id. Each item is { id, type, url, name, description, content, properties, enrichments, enrichmentList, criteria, matched, createdAt }, and enrichments holds each enrichment's value by its title.",
      },
      output: websetOutput,
      sample: exaSamples.create_webset,
      config: z.object({
        query: z.json().default(""),
        count: z.json().default("10"),
        entity: z.enum(entities).default("auto"),
        customEntity: z.json().default(""),
        criteria: z.json().default(""),
        enrichments: z.json().default(""),
        title: z.json().default(""),
        externalId: z.json().default(""),
        wait: z.enum(yesNo).default("no"),
        waitSeconds: waitConfig,
      }),
      fields: [
        {
          kind: "textarea",
          name: "query",
          label: "What to find",
          rows: 2,
          placeholder: "AI startups in Europe that raised a Series A this year",
        },
        {
          kind: "text",
          name: "count",
          label: "How many",
          placeholder: "10",
          help: `From 1 to ${maxWebsetCount.toLocaleString("en-US")}. Exa aims for this many but may find fewer. Each item costs credits.`,
        },
        {
          kind: "select",
          name: "entity",
          label: "Kind of result",
          options: [
            { value: "auto", label: "Let Exa decide" },
            { value: "company", label: "Companies" },
            { value: "person", label: "People" },
            { value: "article", label: "Articles" },
            { value: "research_paper", label: "Research papers" },
            { value: "custom", label: "Something else" },
          ],
        },
        {
          kind: "text",
          name: "customEntity",
          label: "Describe the kind of result",
          placeholder: "Open source GitHub repositories",
          showWhen: { field: "entity", equals: ["custom"] },
        },
        {
          kind: "textarea",
          name: "criteria",
          label: "Criteria",
          rows: 3,
          placeholder: "Is based in Europe\nRaised a Series A in 2026",
          help: `Optional. What every result must meet, one per line, up to ${maxCriteria}. Exa works them out from the query when empty.`,
        },
        {
          kind: "textarea",
          name: "enrichments",
          label: "Enrichments",
          rows: 3,
          placeholder:
            "email: Work email of the CEO\nnumber: Number of employees\nWhat the company sells",
          help: "Optional. Details Exa fills in for each result, one per line. Start a line with text:, date:, number:, email:, phone: or url: to pick the format, or leave it out and Exa picks. Only these prefixes are recognised: any other line, such as Note: the founder, is used whole as the description.",
        },
        {
          kind: "text",
          name: "title",
          label: "Title",
          placeholder: "AI startups in Europe",
          help: "Optional. The name shown in Exa.",
        },
        {
          kind: "text",
          name: "externalId",
          label: "External ID",
          placeholder: "{{ trigger.body.id }}",
          help: "Optional. Your own ID for the webset, up to 300 characters. Exa refuses a second webset with the same one, and Get Webset and List Webset Items can read it by this ID.",
        },
        ...waitFields(
          "webset",
          "Websets often take many minutes. No returns the id right away, for Get Webset to read later.",
          "Get Webset",
        ),
      ],
      validate: (config) => {
        if (isBlank(config.query)) return "Enter what to find.";
        if (config.entity === "custom" && isBlank(config.customEntity)) {
          return "Describe the kind of result to find.";
        }
        return linesOf(config.criteria).length > maxCriteria
          ? `Enter at most ${maxCriteria} criteria.`
          : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const query = requireText(config.query, "Enter what to find.");
        const count =
          numberOptionOf(config.count, {
            label: "How many",
            min: 1,
            max: maxWebsetCount,
            integer: true,
          }) ?? 10;
        const entity = entityOf(config);
        const criteria = criteriaOf(config.criteria);
        const enrichments = linesOf(config.enrichments).map(enrichmentOf);
        const title = optionalTextOf(config.title);
        const externalId = optionalTextOf(config.externalId);
        if (externalId && externalId.length > maxExternalIdLength) {
          throw new Error(`The external ID must be at most ${maxExternalIdLength} characters.`);
        }
        const created = await callExa({
          http,
          values: installed,
          signal,
          ...(externalId
            ? {
                conflict: `A webset with the external ID ${externalId} already exists in Exa. Use another external ID, or read that webset with Get Webset.`,
              }
            : {}),
          request: {
            method: "POST",
            url: `${websetsBase}/websets`,
            json: {
              search: {
                query,
                count,
                ...(entity ? { entity } : {}),
                ...(criteria.length > 0 ? { criteria } : {}),
              },
              ...(enrichments.length > 0 ? { enrichments } : {}),
              ...(title ? { title } : {}),
              ...(externalId ? { externalId } : {}),
            },
            timeoutMs: writeTimeoutMs,
          },
        });
        const id = stringOf(created.id);
        if (!id) throw new Error("Exa did not return the ID of the webset.");
        if (config.wait === "no") return { output: websetWithItemsOf(created) };
        const webset = await readWebset({
          http,
          values: installed,
          signal,
          id,
          waitMs: config.waitSeconds * 1000,
          items: true,
        }).catch(
          keepingId(
            `The webset ${id} was created and may still be running. Read it with Get Webset instead of creating another one.`,
          ),
        );
        return { output: websetWithItemsOf(webset) };
      },
    },
    get_webset: {
      label: "Get Webset",
      description: "Check on a webset and read its first items.",
      keyPrefix: "webset",
      install: "api_key",
      docs: {
        result:
          "{ id, status, finished, title, externalId, metadata, dashboardUrl, searches, enrichments, count, items, createdAt, updatedAt }. status is idle once every search and enrichment is done, and pending, running or paused before. items holds the first 100 items when Include items is on; List Webset Items reads more.",
      },
      output: websetOutput,
      sample: exaSamples.get_webset,
      config: z.object({
        websetId: z.json().default(""),
        includeItems: z.enum(yesNo).default("yes"),
        wait: z.enum(yesNo).default("no"),
        waitSeconds: waitConfig,
      }),
      fields: [
        websetIdField,
        {
          kind: "select",
          name: "includeItems",
          label: "Include items",
          help: "Adds the first 100 items.",
          options: yesNoOptions,
        },
        ...waitFields("webset", null, "another Get Webset"),
      ],
      validate: (config) => (isBlank(config.websetId) ? "Enter a webset ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.websetId, "webset ID");
        const webset = await readWebset({
          http,
          values: installed,
          signal,
          id,
          waitMs: config.wait === "yes" ? config.waitSeconds * 1000 : 0,
          items: config.includeItems === "yes",
        });
        return { output: websetWithItemsOf(webset) };
      },
    },
    list_webset_items: {
      label: "List Webset Items",
      description: "Read the items of a webset, with the details Exa filled in.",
      keyPrefix: "items",
      install: "api_key",
      docs: {
        result:
          "{ count, items, hasMore, nextCursor }. Each item is { id, type, url, name, description, content, properties, enrichments, enrichmentList, criteria, matched, createdAt }. enrichments holds each enrichment's value by its title, and enrichmentList has the status, every value and the sources. matched is false when the item failed a criterion. When hasMore is true, pass nextCursor as Continue from to read on.",
      },
      output: websetItemsOutput,
      sample: exaSamples.list_webset_items,
      config: z.object({
        websetId: z.json().default(""),
        maxItems: z.json().default("100"),
        cursor: z.json().default(""),
      }),
      fields: [
        websetIdField,
        {
          kind: "text",
          name: "maxItems",
          label: "Most items",
          placeholder: "100",
          help: `From 1 to ${maxListedItems}.`,
        },
        {
          kind: "text",
          name: "cursor",
          label: "Continue from",
          placeholder: "{{ nodes.items_1.nextCursor }}",
          help: "Optional. The nextCursor from an earlier List Webset Items node, to read the items after it.",
        },
      ],
      validate: (config) => (isBlank(config.websetId) ? "Enter a webset ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.websetId, "webset ID");
        const maxItems =
          numberOptionOf(config.maxItems, {
            label: "Most items",
            min: 1,
            max: maxListedItems,
            integer: true,
          }) ?? 100;
        const read = (url: string) =>
          callExa({
            http,
            values: installed,
            signal,
            missing: "that webset",
            request: { url, timeoutMs: readTimeoutMs },
          });
        const webset = await read(websetUrlOf(id));
        const websetId = stringOf(webset.id) ?? id;
        const items: JsonValue[] = [];
        let cursor = optionalTextOf(config.cursor);
        let hasMore = false;
        do {
          const query = new URLSearchParams({
            limit: String(Math.min(itemsPerPage, maxItems - items.length)),
            ...(cursor ? { cursor } : {}),
          });
          const page = await read(websetUrlOf(websetId, `/items?${query}`));
          const data = listOf(page.data);
          items.push(...data);
          cursor = stringOf(page.nextCursor);
          hasMore = page.hasMore === true && cursor !== null;
          if (data.length === 0) break;
        } while (hasMore && items.length < maxItems);
        return {
          output: {
            count: items.length,
            items: items.map((item) => websetItemOf(item, webset.enrichments)),
            hasMore,
            nextCursor: hasMore ? cursor : null,
          },
        };
      },
    },
    add_webset_enrichment: {
      label: "Add Webset Enrichment",
      description: "Add a detail for Exa to fill in for every item of a webset.",
      keyPrefix: "enrichment",
      install: "api_key",
      docs: {
        result:
          "{ id, status, websetId, title, description, format, options, createdAt }. Exa fills the enrichment in for every item in the background. Get Webset shows when it is done, and List Webset Items reads the values.",
      },
      output: websetEnrichmentOutput,
      sample: exaSamples.add_webset_enrichment,
      config: z.object({
        websetId: z.json().default(""),
        description: z.json().default(""),
        format: z.enum(enrichmentFormats).default("auto"),
        options: z.json().default(""),
      }),
      fields: [
        websetOnlyIdField,
        {
          kind: "textarea",
          name: "description",
          label: "What to fill in",
          rows: 2,
          placeholder: "The company's latest funding stage",
        },
        {
          kind: "select",
          name: "format",
          label: "Format",
          options: [
            { value: "auto", label: "Let Exa decide" },
            { value: "text", label: "Text" },
            { value: "date", label: "Date" },
            { value: "number", label: "Number" },
            { value: "options", label: "One of a list of options" },
            { value: "email", label: "Email address" },
            { value: "phone", label: "Phone number" },
            { value: "url", label: "URL" },
          ],
        },
        {
          kind: "textarea",
          name: "options",
          label: "Options",
          rows: 3,
          placeholder: "Seed\nSeries A\nSeries B",
          help: `One per line, up to ${maxEnrichmentOptions}.`,
          showWhen: { field: "format", equals: ["options"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.websetId)) return "Enter a webset ID.";
        if (isBlank(config.description)) return "Describe what to fill in.";
        return config.format === "options" && linesOf(config.options).length === 0
          ? "Enter the options to pick from, one per line."
          : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.websetId, "webset ID");
        const description = requireText(config.description, "Describe what to fill in.");
        const options = config.format === "options" ? enrichmentOptionsOf(config.options) : null;
        const body = await callExa({
          http,
          values: installed,
          signal,
          missing: "that webset",
          request: {
            method: "POST",
            url: websetUrlOf(id, "/enrichments"),
            json: {
              description,
              ...(config.format !== "auto" ? { format: config.format } : {}),
              ...(options ? { options } : {}),
            },
            timeoutMs: writeTimeoutMs,
          },
        });
        return {
          output: {
            id: stringOf(body.id) ?? "",
            status: stringOf(body.status),
            websetId: stringOf(body.websetId),
            title: stringOf(body.title),
            description: stringOf(body.description),
            format: stringOf(body.format),
            options: strings(rows(body.options).map((option) => option.label ?? null)),
            createdAt: stringOf(body.createdAt),
          },
        };
      },
    },
    cancel_webset: {
      label: "Cancel Webset",
      description: "Stop every search and enrichment that is still running in a webset.",
      keyPrefix: "cancel_webset",
      install: "api_key",
      docs: {
        result:
          "{ id, status, finished, title, externalId, metadata, dashboardUrl, searches, enrichments, createdAt, updatedAt }. The webset keeps the items it found so far.",
      },
      output: websetSummaryOutput,
      sample: exaSamples.cancel_webset,
      config: z.object({ websetId: z.json().default("") }),
      fields: [websetOnlyIdField],
      validate: (config) => (isBlank(config.websetId) ? "Enter a webset ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.websetId, "webset ID");
        const webset = await callExa({
          http,
          values: installed,
          signal,
          missing: "that webset",
          request: { method: "POST", url: websetUrlOf(id, "/cancel"), timeoutMs: writeTimeoutMs },
        });
        return { output: websetOf(webset) };
      },
    },
    delete_webset: {
      label: "Delete Webset",
      description: "Delete a webset and its items.",
      keyPrefix: "deleted",
      install: "api_key",
      docs: {
        result: "{ id, deleted, title, externalId }. deleted is always true.",
      },
      output: deletedWebsetOutput,
      sample: exaSamples.delete_webset,
      config: z.object({ websetId: z.json().default("") }),
      fields: [websetOnlyIdField],
      validate: (config) => (isBlank(config.websetId) ? "Enter a webset ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.websetId, "webset ID");
        const webset = await callExa({
          http,
          values: installed,
          signal,
          missing: "that webset",
          request: { method: "DELETE", url: websetUrlOf(id), timeoutMs: writeTimeoutMs },
        });
        return {
          output: {
            id: stringOf(webset.id) ?? id,
            deleted: true,
            title: stringOf(webset.title),
            externalId: stringOf(webset.externalId),
          },
        };
      },
    },
  },
});
