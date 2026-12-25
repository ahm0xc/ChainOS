import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import type { ConfigSchema, InstallValues, PluginHttp, TriggerDefinition } from "../contract.ts";
import {
  apiBase,
  callExa,
  detailOf,
  isRecord,
  listOf,
  statusOf,
  stringOf,
  websetsBase,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  answerOptions,
  answerSchemaOf,
  contentsOf,
  isBlank,
  listOptionOf,
  missingSchema,
  numberOptionOf,
  objectSchemaOf,
  optionalTextOf,
  readField,
  readModes,
  requireText,
  summaryQueryField,
  urlListOf,
} from "./input.ts";
import {
  pageChangeOutput,
  searchRunOutput,
  websetEventOutput,
  websetEvents,
} from "./trigger-outputs.ts";
import { exaTriggerSamples } from "./trigger-samples.ts";
import {
  eventOf,
  isFailedRun,
  matchesWebset,
  monitorFormat,
  monitorRunOf,
  rejectionOf,
  searchRunPayloadOf,
  skipped,
  stateOf,
  urlRunPayloadOf,
  websetPayloadOf,
  websetsFormat,
} from "./webhook.ts";

export function exaTrigger<TConfig extends ConfigSchema>(
  definition: TriggerDefinition<TConfig> & { install: "api_key" },
) {
  return definition;
}

const maxMonitorResults = 100;
const maxMonitorUrls = 100;
const maxMonitorCharacters = 1_000_000;
const defaultMonitorCharacters = 5000;
const maxInstructions = 4096;
const maxNameLength = 100;
const hookTimeoutMs = 10_000;
const maxCleanupPages = 5;

const periods = ["1h", "6h", "1d", "7d"] as const;
const failureModes = ["skip", "start"] as const;

const createdBy = "chainos";

const periodField = (label: string) => ({
  kind: "select" as const,
  name: "period",
  label,
  help: "Exa may start a run up to 30 minutes late, and bills each run.",
  options: [
    { value: "1h", label: "Every hour" },
    { value: "6h", label: "Every 6 hours" },
    { value: "1d", label: "Every day" },
    { value: "7d", label: "Every week" },
  ],
});

const failureField = {
  kind: "select" as const,
  name: "onFailure",
  label: "When a check fails",
  help: "Exa can fail a run, for example when the account is out of credits or the key no longer works. status and failReason then say why.",
  options: [
    { value: "skip", label: "Do not start the workflow" },
    { value: "start", label: "Start the workflow" },
  ],
};

const operationNotes =
  "Runs only while the workflow is published and on, and ChainOS must be reachable from the internet at a public https address so Exa can deliver events. Exa delivers only to the live URL of a published workflow that is on, so testing the trigger in the editor shows sample data.";

const repeatNotes =
  "Exa retries a delivery that fails up to 20 times with the same eventId. A repeat of an event that already started a run is skipped for a day. After replacing the API key, turn the workflow off and on again.";

const monitorNotes = `${operationNotes} Turning the workflow on creates a monitor in Exa and turning it off deletes it. Turning it on also deletes any monitor an earlier activation of this trigger left behind. Exa bills each run of the monitor. A failed run starts the workflow only when When a check fails says so, with status and failReason filled in. ${repeatNotes}`;

const unreachable =
  "Exa will only send events to a public https address, and it cannot reach this ChainOS. ChainOS must be reachable from the internet at a public https address, not localhost or a private network. Give ChainOS a public URL, then turn the workflow on again.";

const unreachableWording =
  /localhost|private (ip|network|address|host|range)|\.local\b|public (https |http )?(host|url|address)|webhook\.url|webhook url/i;

function unreachableOf(status: number, body: JsonValue) {
  const detail = detailOf(body);
  if (status !== 400 || !detail || !unreachableWording.test(detail)) return null;
  return `${unreachable} Exa said: ${detail}`;
}

type ExaHook = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

function hookCall(
  hook: ExaHook,
  request: { method?: "GET" | "POST" | "DELETE"; url: string; json?: JsonRecord },
) {
  return callExa({
    http: hook.http,
    values: hook.installed,
    signal: hook.signal,
    explain: unreachableOf,
    request: { ...request, timeoutMs: hookTimeoutMs },
  });
}

function deleteAt(hook: ExaHook, url: string) {
  return callExa({
    http: hook.http,
    values: hook.installed,
    signal: hook.signal,
    allowMissing: true,
    request: { method: "DELETE", url, timeoutMs: hookTimeoutMs },
  });
}

async function hookTagOf(webhookUrl: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(webhookUrl));
  return Array.from(new Uint8Array(digest).slice(0, 8), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

async function tolerated(work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    if (statusOf(error) === 401) throw error;
  }
}

async function listed(hook: ExaHook, firstUrl: string, matches: (entry: JsonRecord) => boolean) {
  const found: string[] = [];
  let url: string | null = firstUrl;
  for (let page = 0; url && page < maxCleanupPages; page++) {
    const body: JsonRecord = await hookCall(hook, { url });
    for (const entry of listOf(body.data)) {
      const id = isRecord(entry) && matches(entry) ? stringOf(entry.id) : null;
      if (id) found.push(id);
    }
    const cursor = body.hasMore === true ? stringOf(body.nextCursor) : null;
    url = cursor ? `${firstUrl}&cursor=${encodeURIComponent(cursor)}` : null;
  }
  return found;
}

async function removeLeftovers(
  hook: ExaHook,
  firstUrl: string,
  deleteBase: string,
  matches: (entry: JsonRecord) => boolean,
) {
  await tolerated(async () => {
    const ids = await listed(hook, firstUrl, matches);
    for (const id of ids) {
      await tolerated(() => deleteAt(hook, `${deleteBase}/${encodeURIComponent(id)}`));
    }
  });
}

async function registered(
  hook: ExaHook,
  input: { url: string; json: JsonRecord; secretKey: string; deleteBase: string },
) {
  const body = await hookCall(hook, { method: "POST", url: input.url, json: input.json });
  const id = stringOf(body.id);
  const secret = stringOf(body[input.secretKey]);
  if (id && secret) return { id, secret };
  if (id)
    await deleteAt(hook, `${input.deleteBase}/${encodeURIComponent(id)}`).catch(() => undefined);
  throw new Error(
    "Exa did not return what it created together with its signing secret. Turn the workflow off and on again.",
  );
}

async function createMonitor(hook: ExaHook, webhookUrl: string, json: JsonRecord) {
  const chainosHook = await hookTagOf(webhookUrl);
  const query = new URLSearchParams({
    type: "all",
    limit: "100",
    "metadata[chainosHook]": chainosHook,
  });
  await removeLeftovers(
    hook,
    `${apiBase}/monitors?${query}`,
    `${apiBase}/monitors`,
    (monitor) => isRecord(monitor.metadata) && monitor.metadata.chainosHook === chainosHook,
  );
  const { id, secret } = await registered(hook, {
    url: `${apiBase}/monitors`,
    json: {
      ...json,
      metadata: { createdBy, chainosHook },
      webhook: { url: webhookUrl, events: ["monitor.run.completed"] },
    },
    secretKey: "webhookSecret",
    deleteBase: `${apiBase}/monitors`,
  });
  return { monitorId: id, secret };
}

async function deleteMonitor(hook: ExaHook, state: JsonValue) {
  const { id } = stateOf(state, "monitorId");
  if (id) await deleteAt(hook, `${apiBase}/monitors/${encodeURIComponent(id)}`);
}

function nameOf(value: JsonValue, fallback: string) {
  return (optionalTextOf(value) ?? `ChainOS: ${fallback}`).slice(0, maxNameLength);
}

function instructionsOf(value: JsonValue) {
  const instructions = optionalTextOf(value);
  if (instructions && instructions.length > maxInstructions) {
    throw new Error(`Keep Only report these changes to ${maxInstructions} characters or fewer.`);
  }
  return instructions;
}

const outputSchemaField = {
  kind: "code" as const,
  name: "outputSchema",
  language: "json" as const,
  label: "Schema",
};

function failureSkipped(
  event: ReturnType<typeof eventOf>,
  onFailure: (typeof failureModes)[number],
) {
  return isFailedRun(event) && onFailure === "skip";
}

export const exaTriggers = {
  search_monitor: exaTrigger({
    kind: "webhook",
    label: "New Search Results",
    description: "Start the workflow each time Exa runs this search again.",
    keyPrefix: "exa_search_monitor",
    install: "api_key",
    docs: {
      result: `{ eventId, eventType, monitorId, runId, status, failReason, count, results, output, grounding, startedAt, completedAt, createdAt }. Each result is { title, url, id, publishedDate, author, image, favicon, text, highlights, summary }, and only what Read each result asked for is filled. output is what Exa wrote about the results, a short text or data shaped like the schema, and grounding lists its sources. Exa sends every result of a run in one delivery, and ChainOS refuses a delivery larger than its webhook body limit, so keep Most results and Most characters small with the full text. ${monitorNotes}`,
    },
    output: searchRunOutput,
    sample: exaTriggerSamples.search_monitor,
    config: z.object({
      query: z.json().default(""),
      period: z.enum(periods).default("1d"),
      numResults: z.json().default("10"),
      includeDomains: z.json().default(""),
      excludeDomains: z.json().default(""),
      contents: z.enum(readModes).default("highlights"),
      maxCharacters: z.json().default(String(defaultMonitorCharacters)),
      summaryQuery: z.json().default(""),
      answerFrom: z.enum(["text", "data"]).default("text"),
      outputSchema: z.json().default(""),
      name: z.json().default(""),
      start: z.enum(["every", "results"]).default("every"),
      onFailure: z.enum(failureModes).default("skip"),
    }),
    fields: [
      {
        kind: "text",
        name: "query",
        label: "Query",
        placeholder: "new open source workflow automation tools",
        help: "Describe what you are looking for in plain words. Exa searches by meaning, not only by keywords.",
      },
      periodField("Run every"),
      {
        kind: "text",
        name: "numResults",
        label: "Most results",
        placeholder: "10",
        help: `From 1 to ${maxMonitorResults}. Exa sends every result of a run in one delivery.`,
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
      readField,
      {
        kind: "text",
        name: "maxCharacters",
        label: "Most characters",
        placeholder: String(defaultMonitorCharacters),
        help: `Cuts the text of each page to this length. ${defaultMonitorCharacters.toLocaleString("en-US")} when empty, up to ${maxMonitorCharacters.toLocaleString("en-US")}. ChainOS refuses a delivery larger than its webhook body limit, 1 MB by default, so large values with many results can be refused and the run lost.`,
        showWhen: { field: "contents", equals: ["text"] },
      },
      summaryQueryField,
      {
        kind: "select",
        name: "answerFrom",
        label: "Write from the results",
        help: "What Exa writes about what each run found, such as what is new.",
        options: answerOptions,
      },
      {
        ...outputSchemaField,
        placeholder:
          '{ "type": "object", "properties": { "tools": { "type": "array", "items": { "type": "string" } } } }',
        help: "A JSON Schema for what Exa writes. Exa allows at most 10 properties in all and 2 levels of nesting, and every array needs items.",
        showWhen: { field: "answerFrom", equals: ["data"] },
      },
      {
        kind: "text",
        name: "name",
        label: "Monitor name",
        placeholder: "Workflow tools",
        help: "Optional. The name of the monitor in Exa.",
      },
      {
        kind: "select",
        name: "start",
        label: "Start the workflow",
        options: [
          { value: "every", label: "Every run" },
          { value: "results", label: "Only when there are results" },
        ],
      },
      failureField,
    ],
    validate: (config) => {
      if (isBlank(config.query)) return "Enter what to search for.";
      return config.answerFrom === "data" && isBlank(config.outputSchema) ? missingSchema : null;
    },
    method: () => "POST",
    parse: async ({ request, config, state }) => {
      const { id, secret } = stateOf(state, "monitorId");
      const rejection = await rejectionOf(request, secret, monitorFormat);
      if (rejection) return rejection;
      const event = monitorRunOf(request.body, id, "search");
      if (!event || failureSkipped(event, config.onFailure)) return skipped();
      const payload = searchRunPayloadOf(event);
      if (config.start === "results" && payload.count === 0 && !isFailedRun(event)) {
        return skipped();
      }
      return { payload, dedupeKey: event.id ?? undefined };
    },
    enable: async ({ config, installed, http, signal, webhookUrl }) => {
      const query = requireText(config.query, "Enter what to search for.");
      const numResults =
        numberOptionOf(config.numResults, {
          label: "Most results",
          min: 1,
          max: maxMonitorResults,
          integer: true,
        }) ?? 10;
      const maxCharacters =
        config.contents === "text"
          ? (numberOptionOf(config.maxCharacters, {
              label: "Most characters",
              min: 1,
              max: maxMonitorCharacters,
              integer: true,
            }) ?? defaultMonitorCharacters)
          : null;
      const includeDomains = listOptionOf(config.includeDomains);
      const excludeDomains = listOptionOf(config.excludeDomains);
      const outputSchema = answerSchemaOf(config.answerFrom, config.outputSchema);
      return createMonitor({ http, installed, signal }, webhookUrl, {
        type: "search",
        name: nameOf(config.name, query),
        search: {
          query,
          numResults,
          ...(includeDomains.length > 0 ? { includeDomains } : {}),
          ...(excludeDomains.length > 0 ? { excludeDomains } : {}),
          contents: contentsOf(config.contents, maxCharacters, config.summaryQuery),
        },
        trigger: { type: "interval", period: config.period },
        ...(outputSchema ? { outputSchema } : {}),
      });
    },
    disable: ({ installed, http, signal, state }) =>
      deleteMonitor({ http, installed, signal }, state),
  }),
  page_change: exaTrigger({
    kind: "webhook",
    label: "Page Changed",
    description: "Start the workflow when a web page changes.",
    keyPrefix: "exa_page_change",
    install: "api_key",
    docs: {
      result: `{ eventId, eventType, monitorId, runId, status, failReason, changed, changedCount, changes, pages, hasMore, completedAt, createdAt }. changes lists each page that changed as { url, content, diff, fetchedAt, previousFetchedAt }, where content is what changed as Exa describes it, or data shaped like the schema. pages lists every page that was checked as { url, hasChange, statusCode, fetchedAt, previousFetchedAt, error }. Exa sends at most 25 pages per check: hasMore is then true, and the workflow starts even when none of those 25 changed. ${monitorNotes}`,
    },
    output: pageChangeOutput,
    sample: exaTriggerSamples.page_change,
    config: z.object({
      urls: z.json().default(""),
      period: z.enum(periods).default("1d"),
      instructions: z.json().default(""),
      outputSchema: z.json().default(""),
      start: z.enum(["changed", "every"]).default("changed"),
      onFailure: z.enum(failureModes).default("skip"),
    }),
    fields: [
      {
        kind: "textarea",
        name: "urls",
        label: "URLs",
        rows: 3,
        placeholder: "https://example.com/pricing\nhttps://example.com/changelog",
        help: `One per line, or separated by a comma and a space, up to ${maxMonitorUrls}.`,
      },
      periodField("Check every"),
      {
        kind: "textarea",
        name: "instructions",
        label: "Only report these changes",
        rows: 2,
        placeholder: "Price changes and new plans",
        help: `Optional. Exa reports only changes that match, up to ${maxInstructions} characters.`,
      },
      {
        ...outputSchemaField,
        placeholder:
          '{ "type": "object", "properties": { "price": { "type": "string" } }, "required": ["price"] }',
        help: "Optional. A JSON Schema, so each change comes back as data with these fields.",
      },
      {
        kind: "select",
        name: "start",
        label: "Start the workflow",
        options: [
          { value: "changed", label: "Only when something changed" },
          { value: "every", label: "Every check" },
        ],
      },
      failureField,
    ],
    validate: (config) => (isBlank(config.urls) ? "Enter at least one URL." : null),
    method: () => "POST",
    parse: async ({ request, config, state }) => {
      const { id, secret } = stateOf(state, "monitorId");
      const rejection = await rejectionOf(request, secret, monitorFormat);
      if (rejection) return rejection;
      const event = monitorRunOf(request.body, id, "url");
      if (!event || failureSkipped(event, config.onFailure)) return skipped();
      const payload = urlRunPayloadOf(event);
      const quiet = !payload.changed && !payload.hasMore && !isFailedRun(event);
      if (config.start === "changed" && quiet) return skipped();
      return { payload, dedupeKey: event.id ?? undefined };
    },
    enable: async ({ config, installed, http, signal, webhookUrl }) => {
      const urls = urlListOf(config.urls, maxMonitorUrls);
      const instructions = instructionsOf(config.instructions);
      const outputSchema = objectSchemaOf(config.outputSchema);
      const first = urls[0]!;
      return createMonitor({ http, installed, signal }, webhookUrl, {
        type: "url",
        name: nameOf(null, urls.length > 1 ? `${first} and ${urls.length - 1} more` : first),
        ...(urls.length === 1 ? { url: first } : { urls }),
        ...(instructions ? { instructions } : {}),
        ...(outputSchema ? { outputSchema } : {}),
        trigger: { type: "interval", period: config.period },
      });
    },
    disable: ({ installed, http, signal, state }) =>
      deleteMonitor({ http, installed, signal }, state),
  }),
  webset_event: exaTrigger({
    kind: "webhook",
    label: "Webset Event",
    description:
      "Start the workflow when a webset finds an item, fills in an enrichment or finishes.",
    keyPrefix: "exa_webset_event",
    install: "api_key",
    docs: {
      result: `{ eventId, eventType, websetId, createdAt, item, webset, search }. Only one of item, webset and search is filled, depending on the event. item is { id, type, url, name, description, content, properties, enrichments, enrichmentList, criteria, matched, createdAt }, as in List Webset Items, except that an event carries no enrichment titles, so enrichments holds each value by the enrichment's ID. webset is { id, status, finished, title, externalId, metadata, dashboardUrl, searches, enrichments, createdAt, updatedAt }. search is { id, status, query, entityType, criteria, count, found, analyzed, completion, canceledReason, createdAt, updatedAt }. ${operationNotes} Turning the workflow on adds a webhook to the Exa team and turning it off removes it. Turning it on also removes any webhook an earlier activation of this trigger left behind. The webhook hears every webset of the team, so use Only this webset to pick one. ${repeatNotes}`,
    },
    output: (config) => websetEventOutput(config.event),
    sample: (config) => exaTriggerSamples.webset_event(config.event),
    config: z.object({
      event: z.enum(websetEvents).default("webset.item.created"),
      webset: z.json().default(""),
    }),
    fields: [
      {
        kind: "select",
        name: "event",
        label: "Event",
        options: [
          { value: "webset.item.created", label: "An item is added" },
          { value: "webset.item.enriched", label: "An item is enriched" },
          { value: "webset.idle", label: "A webset finishes" },
          { value: "webset.search.completed", label: "A search finishes" },
        ],
      },
      {
        kind: "text",
        name: "webset",
        label: "Only this webset",
        placeholder: "webset_01jk8m2x3y4z",
        help: "Optional. The webset ID, not the external ID: item and search events carry only the webset ID. Leave empty for every webset of the team.",
      },
    ],
    method: () => "POST",
    parse: async ({ request, config, state }) => {
      const { secret } = stateOf(state, "webhookId");
      const rejection = await rejectionOf(request, secret, websetsFormat);
      if (rejection) return rejection;
      const event = eventOf(request.body);
      if (event.type !== config.event) return skipped();
      if (!matchesWebset(event, optionalTextOf(config.webset))) return skipped();
      return { payload: websetPayloadOf(event), dedupeKey: event.id ?? undefined };
    },
    enable: async ({ config, installed, http, signal, webhookUrl }) => {
      const hook = { http, installed, signal };
      await removeLeftovers(
        hook,
        `${websetsBase}/webhooks?limit=200`,
        `${websetsBase}/webhooks`,
        (webhook) => webhook.url === webhookUrl,
      );
      const { id, secret } = await registered(hook, {
        url: `${websetsBase}/webhooks`,
        json: { events: [config.event], url: webhookUrl, metadata: { createdBy } },
        secretKey: "secret",
        deleteBase: `${websetsBase}/webhooks`,
      });
      return { webhookId: id, secret };
    },
    disable: async ({ installed, http, signal, state }) => {
      const { id } = stateOf(state, "webhookId");
      if (id) {
        await deleteAt(
          { http, installed, signal },
          `${websetsBase}/webhooks/${encodeURIComponent(id)}`,
        );
      }
    },
  }),
};
