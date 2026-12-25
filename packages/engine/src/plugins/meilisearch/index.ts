import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, NodeContext } from "../contract.ts";
import { pairSchema } from "../core/schemas.ts";
import {
  callMeilisearch,
  codeOf,
  failureOf,
  instanceUrlOf,
  keyOf,
  listOf,
  numberOf,
  recordOf,
  sendMeilisearch,
  stringOf,
} from "./api.ts";
import type { JsonRecord, MeilisearchRequest } from "./api.ts";
import { safeFilter, safeJsonFilters } from "./filters.ts";
import {
  documentIdOf,
  documentsOf,
  filterOf,
  indexUidOf,
  integerOf,
  isBlank,
  listFieldOf,
  objectOf,
  optionalTextOf,
  queriesOf,
  ratioOf,
  swapsOf,
  taskUidOf,
  templatedDocumentIdsOf,
} from "./input.ts";
import {
  documentListOutput,
  documentOutput,
  indexListOutput,
  indexStatsOutput,
  multiSearchOutput,
  searchOutput,
  settingsOutput,
  similarOutput,
  taskOutput,
} from "./outputs.ts";
import { meilisearchSamples } from "./samples.ts";
import { meilisearchSetup } from "./setup.ts";
import { settleTask, taskOf, waitForTask } from "./tasks.ts";
import { finishedStatuses, pollFinishedTasks } from "./triggers.ts";

const yesNo = ["yes", "no"] as const;
const writeModes = ["replace", "update"] as const;
const deleteModes = ["ids", "filter", "all"] as const;
const statuses = ["any", ...finishedStatuses] as const;
const intervals = ["1", "5", "15", "30", "60"] as const;
const taskTypes = [
  "any",
  "documentAdditionOrUpdate",
  "documentDeletion",
  "documentEdition",
  "settingsUpdate",
  "indexCreation",
  "indexUpdate",
  "indexDeletion",
  "indexSwap",
  "taskCancelation",
  "taskDeletion",
  "dumpCreation",
  "snapshotCreation",
] as const;

const defaultLimit = 20;
const maxLimit = 1000;
const maxOffset = 1_000_000_000;
const defaultWaitSeconds = 60;
const maxWaitSeconds = 600;
const defaultSemanticRatio = 0.5;

const yesNoOptions = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const indexField: FieldSpec = {
  kind: "text",
  name: "index",
  label: "Index",
  placeholder: "movies",
  help: "The index UID.",
};

const filterField: FieldSpec = {
  kind: "textarea",
  rows: 2,
  name: "filter",
  label: "Filter",
  placeholder: "genres = Action AND rating > 3",
  help: "Optional. A Meilisearch filter expression. The attributes must be filterable. A value from an expression is quoted so it stays one value. An expression that is the whole field is used as the filter itself, so never fill it with text from outside.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxLimit}. Default ${defaultLimit}.`,
};

const offsetField: FieldSpec = {
  kind: "text",
  name: "offset",
  label: "Skip results",
  placeholder: "0",
};

const attributesField: FieldSpec = {
  kind: "text",
  name: "fields",
  label: "Fields to return",
  placeholder: "id, title",
  help: "Optional. Every displayed attribute when empty.",
};

const documentIdField: FieldSpec = {
  kind: "text",
  name: "documentId",
  label: "Document ID",
  placeholder: "{{ trigger.body.id }}",
  help: "The value of the primary key.",
};

const waitSecondsField: FieldSpec = {
  kind: "text",
  name: "waitSeconds",
  label: "Wait up to, in seconds",
  help: `From 1 to ${maxWaitSeconds}. Default ${defaultWaitSeconds}. A task that takes longer is returned as it is.`,
  showWhen: { field: "wait", equals: ["yes"] },
};

const waitFields: FieldSpec[] = [
  {
    kind: "select",
    name: "wait",
    label: "Wait until it is done",
    help: "The next node then sees the change. The workflow fails if the task fails.",
    options: yesNoOptions,
  },
  waitSecondsField,
];

const waitConfig = {
  wait: z.enum(yesNo).default("yes"),
  waitSeconds: z.json().default(String(defaultWaitSeconds)),
};

const indexConfig = { index: z.json().default("") };

const pageConfig = {
  limit: z.json().default(String(defaultLimit)),
  offset: z.json().default(""),
};

const requireIndex = (config: Record<string, JsonValue>) =>
  isBlank(config.index) ? "Enter an index." : null;

function waitOptionsOf(config: { wait: "yes" | "no"; waitSeconds: JsonValue }) {
  const wait = config.wait === "yes";
  const seconds = wait
    ? integerOf(config.waitSeconds, {
        label: "Wait up to",
        min: 1,
        max: maxWaitSeconds,
        fallback: defaultWaitSeconds,
      })
    : 0;
  return { wait, waitMs: seconds * 1000 };
}

function limitOf(value: JsonValue) {
  return integerOf(value, {
    label: "Most results",
    min: 1,
    max: maxLimit,
    fallback: defaultLimit,
  });
}

function offsetOf(value: JsonValue) {
  return integerOf(value, { label: "Skip results", min: 0, max: maxOffset, fallback: 0 });
}

function indexPathOf(index: JsonValue) {
  return `/indexes/${indexUidOf(index)}`;
}

async function writeTask(
  context: Pick<NodeContext<unknown>, "http" | "installed" | "signal">,
  config: { wait: "yes" | "no"; waitSeconds: JsonValue },
  request: MeilisearchRequest,
) {
  const options = waitOptionsOf(config);
  const call = { http: context.http, values: context.installed };
  const task = taskOf(await callMeilisearch(call, request));
  return { output: await settleTask(call, task, { ...options, signal: context.signal }) };
}

function pageOf(body: JsonValue) {
  const result = recordOf(body);
  const hits = listOf(result.hits);
  return {
    hits,
    count: hits.length,
    estimatedTotalHits: numberOf(result.estimatedTotalHits),
    totalHits: numberOf(result.totalHits),
    processingTimeMs: numberOf(result.processingTimeMs) ?? 0,
  };
}

function searchResultOf(body: JsonValue) {
  const result = recordOf(body);
  return {
    ...pageOf(body),
    query: stringOf(result.query),
    facetDistribution: result.facetDistribution ?? null,
  };
}

function searchBodyOf(config: {
  query: JsonValue;
  filter: JsonValue;
  sort: JsonValue;
  limit: JsonValue;
  offset: JsonValue;
  fields: JsonValue;
  embedder: JsonValue;
  semanticRatio: JsonValue;
  options: JsonValue;
}): JsonRecord {
  const filter = filterOf(config.filter);
  const sort = listFieldOf(config.sort, "Sort");
  const fields = listFieldOf(config.fields, "Fields to return");
  const embedder = optionalTextOf(config.embedder);
  return {
    limit: defaultLimit,
    ...objectOf(config.options, "Extra options"),
    q: optionalTextOf(config.query) ?? "",
    ...(isBlank(config.limit) ? {} : { limit: limitOf(config.limit) }),
    ...(isBlank(config.offset) ? {} : { offset: offsetOf(config.offset) }),
    ...(filter === null ? {} : { filter }),
    ...(sort ? { sort } : {}),
    ...(fields ? { attributesToRetrieve: fields } : {}),
    ...(embedder
      ? {
          hybrid: {
            embedder,
            semanticRatio: ratioOf(config.semanticRatio, defaultSemanticRatio),
          },
        }
      : {}),
  };
}

const taskFilterConfig = {
  index: z.json().default(""),
  taskType: z.enum(taskTypes).default("any"),
  interval: z.enum(intervals).default("5"),
};

const taskIndexField: FieldSpec = {
  kind: "text",
  name: "index",
  label: "Only this index",
  placeholder: "movies",
  help: "Optional. Index swaps belong to no index, so they are left out when this is set.",
};

const taskTypeField: FieldSpec = {
  kind: "select",
  name: "taskType",
  label: "Only this kind of task",
  options: taskTypes.map((type) => ({ value: type, label: type === "any" ? "Any" : type })),
};

const intervalField: FieldSpec = {
  kind: "select",
  name: "interval",
  label: "Check every",
  help: "Your plan may set a longer minimum.",
  options: [
    { value: "1", label: "Minute" },
    { value: "5", label: "5 minutes" },
    { value: "15", label: "15 minutes" },
    { value: "30", label: "30 minutes" },
    { value: "60", label: "Hour" },
  ],
};

function watchOf(
  config: { index: JsonValue; taskType: (typeof taskTypes)[number] },
  status: (typeof statuses)[number],
) {
  return {
    indexUid: isBlank(config.index) ? null : indexUidOf(config.index),
    status: status === "any" ? null : status,
    type: config.taskType === "any" ? null : config.taskType,
  };
}

export const meilisearchPlugin = definePlugin({
  id: "meilisearch",
  name: "Meilisearch",
  description: "Search and manage your indexes and documents, and react to finished tasks.",
  icon: "Database",
  hosts: ["*"],
  installs: {
    instance: {
      label: "Meilisearch instance",
      description: "Work with a Meilisearch Cloud project or your own server using an API key.",
      setupGuide: "/general/plugins/meilisearch/#set-up",
      setup: meilisearchSetup,
      fields: [
        {
          kind: "text",
          name: "url",
          label: "Instance URL",
          placeholder: "https://ms-abc123.meilisearch.io",
        },
        { kind: "secret", name: "apiKey", label: "API key" },
      ],
      test: async ({ values, http }) => {
        keyOf(values);
        const host = new URL(instanceUrlOf(values)).host;
        const call = { http, values };
        const version = await sendMeilisearch(call, { path: "/version" });
        if (version.status === 403) {
          const indexes = await sendMeilisearch(call, {
            path: "/indexes",
            params: new URLSearchParams({ limit: "1" }),
          });
          if (indexes.status === 403) {
            throw new Error(
              "Meilisearch did not accept the API key. Check that it was copied completely and has not expired. A custom key also needs the version or indexes.get action.",
            );
          }
          if (indexes.status >= 300) throw new Error(failureOf(indexes.status, indexes.body));
          return `Connected to ${host}.`;
        }
        if (version.status >= 300) throw new Error(failureOf(version.status, version.body));
        const number = stringOf(recordOf(version.body).pkgVersion);
        if (!number) throw new Error(`${host} did not answer like a Meilisearch instance.`);
        return `Connected to Meilisearch ${number} at ${host}.`;
      },
    },
  },
  triggers: {
    task_finished: {
      kind: "poll",
      label: "Task Finished",
      description: "Start a run when Meilisearch finishes a task, such as indexing documents.",
      keyPrefix: "meilisearch_task",
      install: "instance",
      docs: {
        result:
          "{ uid, taskUid, indexUid, status, type, details, error, duration, enqueuedAt, startedAt, finishedAt }. Tasks are checked on a timer while the workflow is published and on.",
      },
      output: taskOutput,
      sample: meilisearchSamples.task,
      config: z.object({ ...taskFilterConfig, status: z.enum(statuses).default("any") }),
      fields: [
        taskIndexField,
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any" },
            { value: "succeeded", label: "Succeeded" },
            { value: "failed", label: "Failed" },
            { value: "canceled", label: "Canceled" },
          ],
        },
        taskTypeField,
        intervalField,
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: ({ config, installed, http, state, limit }) =>
        pollFinishedTasks(
          { http, values: installed },
          { ...watchOf(config, config.status), state, limit },
        ),
    },
    task_failed: {
      kind: "poll",
      label: "Task Failed",
      description: "Start a run when a Meilisearch task fails, such as a rejected document batch.",
      keyPrefix: "meilisearch_failed_task",
      install: "instance",
      docs: {
        result:
          "The failed task, in the same form as Task Finished. error holds the message and code.",
      },
      output: taskOutput,
      sample: meilisearchSamples.failedTask,
      config: z.object(taskFilterConfig),
      fields: [taskIndexField, taskTypeField, intervalField],
      everyMinutes: (config) => Number(config.interval),
      poll: ({ config, installed, http, state, limit }) =>
        pollFinishedTasks(
          { http, values: installed },
          { ...watchOf(config, "failed"), state, limit },
        ),
    },
  },
  actions: {
    search: {
      label: "Search",
      description: "Search an index with filters, sorting and optional semantic search.",
      keyPrefix: "meilisearch_search",
      install: "instance",
      docs: {
        result:
          "{ hits, count, estimatedTotalHits, totalHits, processingTimeMs, query, facetDistribution }.",
      },
      output: searchOutput,
      sample: meilisearchSamples.search,
      config: z.object({
        ...indexConfig,
        query: z.json().default(""),
        filter: z.json().default(""),
        sort: z.json().default(""),
        ...pageConfig,
        limit: z.json().default(""),
        fields: z.json().default(""),
        embedder: z.json().default(""),
        semanticRatio: z.json().default(""),
        options: z.json().default(""),
      }),
      fields: [
        indexField,
        { kind: "text", name: "query", label: "Query", placeholder: "batman" },
        filterField,
        {
          kind: "textarea",
          rows: 2,
          name: "sort",
          label: "Sort",
          placeholder: "release_date:desc",
          help: "Optional. attribute:asc or attribute:desc, separated by commas or lines.",
        },
        limitField,
        offsetField,
        attributesField,
        {
          kind: "text",
          name: "embedder",
          label: "Embedder",
          placeholder: "default",
          help: "Optional. Turns on hybrid search with this embedder from the index settings.",
        },
        {
          kind: "text",
          name: "semanticRatio",
          label: "Semantic ratio",
          help: `From 0, keywords only, to 1, meaning only. Default ${defaultSemanticRatio}. Used with an embedder.`,
        },
        {
          kind: "code",
          language: "json",
          name: "options",
          label: "Extra options",
          placeholder: '{ "facets": ["genres"], "attributesToHighlight": ["title"] }',
          help: "Optional. Other search parameters. A field filled in above wins.",
        },
      ],
      validate: requireIndex,
      run: async ({ config, installed, http, node, evaluate }) => {
        const context = { node, evaluate };
        const body = await callMeilisearch(
          { http, values: installed },
          {
            method: "POST",
            path: `${indexPathOf(config.index)}/search`,
            json: searchBodyOf({
              ...config,
              filter: await safeFilter(context, "filter", config.filter),
              options: await safeJsonFilters(context, "options", config.options),
            }),
          },
        );
        return { output: searchResultOf(body) };
      },
    },
    multi_search: {
      label: "Multi Search",
      description: "Run several searches at once, across one or more indexes.",
      keyPrefix: "meilisearch_multi_search",
      install: "instance",
      docs: {
        result: "{ results, count }, or the same fields as Search when Federation is filled in.",
      },
      output: (config) => (isBlank(config.federation) ? multiSearchOutput : searchOutput),
      sample: (config) =>
        isBlank(config.federation) ? meilisearchSamples.multiSearch : meilisearchSamples.search,
      config: z.object({ queries: z.json().default(""), federation: z.json().default("") }),
      fields: [
        {
          kind: "code",
          language: "json",
          name: "queries",
          label: "Queries",
          placeholder: '[{ "indexUid": "movies", "q": "batman" }]',
          help: "A list of searches. Each one needs an indexUid.",
        },
        {
          kind: "code",
          language: "json",
          name: "federation",
          label: "Federation",
          placeholder: '{ "limit": 20 }',
          help: "Optional. Merges every result into one ranked list. Use {} for the defaults.",
        },
      ],
      validate: (config) => (isBlank(config.queries) ? "Enter the queries." : null),
      run: async ({ config, installed, http, node, evaluate }) => {
        const federation = objectOf(config.federation, "Federation");
        const queries = await safeJsonFilters({ node, evaluate }, "queries", config.queries);
        const body = await callMeilisearch(
          { http, values: installed },
          {
            method: "POST",
            path: "/multi-search",
            json: { queries: queriesOf(queries), ...(federation ? { federation } : {}) },
          },
        );
        if (federation) return { output: searchResultOf(body) };
        const results = listOf(recordOf(body).results);
        return { output: { results, count: results.length } };
      },
    },
    similar_documents: {
      label: "Find Similar Documents",
      description: "Find documents that mean something close to one document.",
      keyPrefix: "meilisearch_similar",
      install: "instance",
      docs: {
        result: "{ hits, count, estimatedTotalHits, totalHits, processingTimeMs, id }.",
      },
      output: similarOutput,
      sample: meilisearchSamples.similar,
      config: z.object({
        ...indexConfig,
        documentId: z.json().default(""),
        embedder: z.json().default(""),
        limit: z.json().default(String(defaultLimit)),
        filter: z.json().default(""),
      }),
      fields: [
        indexField,
        documentIdField,
        {
          kind: "text",
          name: "embedder",
          label: "Embedder",
          placeholder: "default",
          help: "An embedder from the index settings.",
        },
        limitField,
        filterField,
      ],
      validate: (config) =>
        requireIndex(config) ??
        (isBlank(config.documentId) ? "Enter a document ID." : null) ??
        (isBlank(config.embedder) ? "Enter an embedder." : null),
      run: async ({ config, installed, http, node, evaluate }) => {
        const id = documentIdOf(config.documentId);
        const embedder = optionalTextOf(config.embedder);
        if (!embedder) throw new Error("Enter an embedder.");
        const filter = filterOf(await safeFilter({ node, evaluate }, "filter", config.filter));
        const body = await callMeilisearch(
          { http, values: installed },
          {
            method: "POST",
            path: `${indexPathOf(config.index)}/similar`,
            json: {
              id,
              embedder,
              limit: limitOf(config.limit),
              ...(filter === null ? {} : { filter }),
            },
          },
        );
        return { output: { ...pageOf(body), id } };
      },
    },
    add_documents: {
      label: "Add or Update Documents",
      description: "Index new documents, or replace or update the ones that exist.",
      keyPrefix: "meilisearch_add_documents",
      install: "instance",
      docs: { result: "The task, with its taskUid and status." },
      output: taskOutput,
      sample: meilisearchSamples.task,
      config: z.object({
        ...indexConfig,
        documents: z.json().default(""),
        mode: z.enum(writeModes).default("replace"),
        primaryKey: z.json().default(""),
        ...waitConfig,
      }),
      fields: [
        indexField,
        {
          kind: "code",
          language: "json",
          name: "documents",
          label: "Documents",
          placeholder: '[{ "id": 1, "title": "Batman" }]',
          help: "One JSON object, or a list of objects.",
        },
        {
          kind: "select",
          name: "mode",
          label: "When a document exists",
          options: [
            { value: "replace", label: "Replace it" },
            { value: "update", label: "Update only the given fields" },
          ],
        },
        {
          kind: "text",
          name: "primaryKey",
          label: "Primary key",
          placeholder: "id",
          help: "Optional. Used when the index has no primary key yet.",
        },
        ...waitFields,
      ],
      validate: (config) =>
        requireIndex(config) ?? (isBlank(config.documents) ? "Enter the documents." : null),
      run: ({ config, ...context }) => {
        const primaryKey = optionalTextOf(config.primaryKey);
        return writeTask(context, config, {
          method: config.mode === "update" ? "PUT" : "POST",
          path: `${indexPathOf(config.index)}/documents`,
          ...(primaryKey ? { params: new URLSearchParams({ primaryKey }) } : {}),
          json: documentsOf(config.documents),
        });
      },
    },
    get_document: {
      label: "Get Document",
      description: "Look up one document by its ID.",
      keyPrefix: "meilisearch_document",
      install: "instance",
      docs: { result: "{ found, document }. document is null when there is none with that ID." },
      output: documentOutput,
      sample: meilisearchSamples.document,
      config: z.object({
        ...indexConfig,
        documentId: z.json().default(""),
        fields: z.json().default(""),
      }),
      fields: [indexField, documentIdField, attributesField],
      validate: (config) =>
        requireIndex(config) ?? (isBlank(config.documentId) ? "Enter a document ID." : null),
      run: async ({ config, installed, http }) => {
        const fields = listFieldOf(config.fields, "Fields to return");
        const response = await sendMeilisearch(
          { http, values: installed },
          {
            path: `${indexPathOf(config.index)}/documents/${documentIdOf(config.documentId)}`,
            ...(fields ? { params: new URLSearchParams({ fields: fields.join(",") }) } : {}),
          },
        );
        if (response.status === 404 && codeOf(response.body) === "document_not_found") {
          return { output: { found: false, document: null } };
        }
        if (response.status >= 300) throw new Error(failureOf(response.status, response.body));
        return { output: { found: true, document: response.body } };
      },
    },
    list_documents: {
      label: "List Documents",
      description: "Read documents from an index, one page at a time.",
      keyPrefix: "meilisearch_documents",
      install: "instance",
      docs: { result: "{ documents, count, total, limit, offset }." },
      output: documentListOutput,
      sample: meilisearchSamples.documents,
      config: z.object({
        ...indexConfig,
        filter: z.json().default(""),
        ...pageConfig,
        fields: z.json().default(""),
      }),
      fields: [indexField, filterField, limitField, offsetField, attributesField],
      validate: requireIndex,
      run: async ({ config, installed, http, node, evaluate }) => {
        const filter = filterOf(await safeFilter({ node, evaluate }, "filter", config.filter));
        const fields = listFieldOf(config.fields, "Fields to return");
        const limit = limitOf(config.limit);
        const offset = offsetOf(config.offset);
        const body = recordOf(
          await callMeilisearch(
            { http, values: installed },
            {
              method: "POST",
              path: `${indexPathOf(config.index)}/documents/fetch`,
              json: {
                limit,
                offset,
                ...(filter === null ? {} : { filter }),
                ...(fields ? { fields } : {}),
              },
            },
          ),
        );
        const documents = listOf(body.results);
        return {
          output: {
            documents,
            count: documents.length,
            total: numberOf(body.total) ?? documents.length,
            limit,
            offset,
          },
        };
      },
    },
    delete_documents: {
      label: "Delete Documents",
      description: "Delete documents by ID or filter, or empty the whole index.",
      keyPrefix: "meilisearch_delete_documents",
      install: "instance",
      docs: { result: "The task. details.deletedDocuments counts them once it is done." },
      output: taskOutput,
      sample: meilisearchSamples.task,
      config: z.object({
        ...indexConfig,
        mode: z.enum(deleteModes).default("ids"),
        ids: z.json().default(""),
        filter: z.json().default(""),
        ...waitConfig,
      }),
      fields: [
        indexField,
        {
          kind: "select",
          name: "mode",
          label: "Delete",
          options: [
            { value: "ids", label: "Documents by ID" },
            { value: "filter", label: "Documents matching a filter" },
            { value: "all", label: "All documents in the index" },
          ],
        },
        {
          kind: "textarea",
          rows: 2,
          name: "ids",
          label: "Document IDs",
          placeholder: "1, 2, 3",
          help: "Separated by commas or lines, or a list from an earlier node. A value from an expression is one ID and is not split.",
          showWhen: { field: "mode", equals: ["ids"] },
        },
        {
          ...filterField,
          help: "A Meilisearch filter expression. The attributes must be filterable. A value from an expression is quoted so it stays one value. An expression that is the whole field is used as the filter itself, so never fill it with text from outside: it can match, and delete, every document.",
          showWhen: { field: "mode", equals: ["filter"] },
        },
        ...waitFields,
      ],
      validate: (config) =>
        requireIndex(config) ??
        ((config.mode ?? "ids") === "ids" && isBlank(config.ids)
          ? "Enter the document IDs."
          : null) ??
        (config.mode === "filter" && isBlank(config.filter) ? "Enter a filter." : null),
      run: async ({ config, ...context }) => {
        const path = `${indexPathOf(config.index)}/documents`;
        if (config.mode === "all") {
          return writeTask(context, config, { method: "DELETE", path });
        }
        if (config.mode === "filter") {
          const filter = filterOf(await safeFilter(context, "filter", config.filter));
          if (filter === null) throw new Error("Enter a filter.");
          return writeTask(context, config, {
            method: "POST",
            path: `${path}/delete`,
            json: { filter },
          });
        }
        return writeTask(context, config, {
          method: "POST",
          path: `${path}/delete-batch`,
          json: await templatedDocumentIdsOf(config.ids, context.node.config.ids, context.evaluate),
        });
      },
    },
    list_indexes: {
      label: "List Indexes",
      description: "List the indexes of the instance.",
      keyPrefix: "meilisearch_indexes",
      install: "instance",
      docs: { result: "{ indexes, count, total }." },
      output: indexListOutput,
      sample: meilisearchSamples.indexes,
      config: z.object(pageConfig),
      fields: [limitField, offsetField],
      run: async ({ config, installed, http }) => {
        const params = new URLSearchParams({
          limit: String(limitOf(config.limit)),
          offset: String(offsetOf(config.offset)),
        });
        const body = recordOf(
          await callMeilisearch({ http, values: installed }, { path: "/indexes", params }),
        );
        const indexes = listOf(body.results).map((value) => {
          const index = recordOf(value);
          return {
            uid: stringOf(index.uid) ?? "",
            primaryKey: stringOf(index.primaryKey),
            createdAt: stringOf(index.createdAt),
            updatedAt: stringOf(index.updatedAt),
          };
        });
        return {
          output: { indexes, count: indexes.length, total: numberOf(body.total) ?? indexes.length },
        };
      },
    },
    create_index: {
      label: "Create Index",
      description: "Make a new, empty index.",
      keyPrefix: "meilisearch_create_index",
      install: "instance",
      docs: { result: "The task." },
      output: taskOutput,
      sample: meilisearchSamples.task,
      config: z.object({ ...indexConfig, primaryKey: z.json().default(""), ...waitConfig }),
      fields: [
        indexField,
        {
          kind: "text",
          name: "primaryKey",
          label: "Primary key",
          placeholder: "id",
          help: "Optional. Guessed from the first documents when empty.",
        },
        ...waitFields,
      ],
      validate: requireIndex,
      run: ({ config, ...context }) => {
        const primaryKey = optionalTextOf(config.primaryKey);
        return writeTask(context, config, {
          method: "POST",
          path: "/indexes",
          json: { uid: indexUidOf(config.index), ...(primaryKey ? { primaryKey } : {}) },
        });
      },
    },
    delete_index: {
      label: "Delete Index",
      description: "Delete an index with all its documents and settings.",
      keyPrefix: "meilisearch_delete_index",
      install: "instance",
      docs: { result: "The task." },
      output: taskOutput,
      sample: meilisearchSamples.task,
      config: z.object({ ...indexConfig, ...waitConfig }),
      fields: [indexField, ...waitFields],
      validate: requireIndex,
      run: ({ config, ...context }) =>
        writeTask(context, config, { method: "DELETE", path: indexPathOf(config.index) }),
    },
    get_index_stats: {
      label: "Get Index Stats",
      description: "Count the documents of an index and see whether it is indexing.",
      keyPrefix: "meilisearch_stats",
      install: "instance",
      docs: { result: "{ indexUid, numberOfDocuments, isIndexing, fieldDistribution }." },
      output: indexStatsOutput,
      sample: meilisearchSamples.stats,
      config: z.object(indexConfig),
      fields: [indexField],
      validate: requireIndex,
      run: async ({ config, installed, http }) => {
        const indexUid = indexUidOf(config.index);
        const body = recordOf(
          await callMeilisearch(
            { http, values: installed },
            { path: `/indexes/${indexUid}/stats` },
          ),
        );
        return {
          output: {
            indexUid,
            numberOfDocuments: numberOf(body.numberOfDocuments) ?? 0,
            isIndexing: body.isIndexing === true,
            fieldDistribution: recordOf(body.fieldDistribution),
          },
        };
      },
    },
    get_settings: {
      label: "Get Settings",
      description: "Read the settings of an index.",
      keyPrefix: "meilisearch_settings",
      install: "instance",
      docs: { result: "{ indexUid, settings }." },
      output: settingsOutput,
      sample: meilisearchSamples.settings,
      config: z.object(indexConfig),
      fields: [indexField],
      validate: requireIndex,
      run: async ({ config, installed, http }) => {
        const indexUid = indexUidOf(config.index);
        const settings = recordOf(
          await callMeilisearch(
            { http, values: installed },
            { path: `/indexes/${indexUid}/settings` },
          ),
        );
        return { output: { indexUid, settings } };
      },
    },
    update_settings: {
      label: "Update Settings",
      description: "Change settings such as filterable and sortable attributes.",
      keyPrefix: "meilisearch_update_settings",
      install: "instance",
      docs: { result: "The task." },
      output: taskOutput,
      sample: meilisearchSamples.task,
      config: z.object({ ...indexConfig, settings: z.json().default(""), ...waitConfig }),
      fields: [
        indexField,
        {
          kind: "code",
          language: "json",
          name: "settings",
          label: "Settings",
          placeholder: '{ "filterableAttributes": ["genres"] }',
          help: "Only the settings given here change. null resets one to its default.",
        },
        ...waitFields,
      ],
      validate: (config) =>
        requireIndex(config) ?? (isBlank(config.settings) ? "Enter the settings." : null),
      run: ({ config, ...context }) => {
        const settings = objectOf(config.settings, "Settings");
        if (!settings || Object.keys(settings).length === 0) {
          throw new Error("Enter the settings.");
        }
        return writeTask(context, config, {
          method: "PATCH",
          path: `${indexPathOf(config.index)}/settings`,
          json: settings,
        });
      },
    },
    swap_indexes: {
      label: "Swap Indexes",
      description: "Exchange two indexes at once, to reindex without downtime.",
      keyPrefix: "meilisearch_swap",
      install: "instance",
      docs: { result: "The task." },
      output: taskOutput,
      sample: meilisearchSamples.task,
      config: z.object({ swaps: z.array(pairSchema).default([]), ...waitConfig }),
      fields: [
        {
          kind: "pairs",
          name: "swaps",
          label: "Indexes to swap",
          keyPlaceholder: "movies",
          valuePlaceholder: "movies_new",
        },
        ...waitFields,
      ],
      validate: (config) =>
        Array.isArray(config.swaps) && config.swaps.length > 0
          ? null
          : "Add at least one pair of indexes to swap.",
      run: ({ config, ...context }) =>
        writeTask(context, config, {
          method: "POST",
          path: "/swap-indexes",
          json: swapsOf(config.swaps),
        }),
    },
    get_task: {
      label: "Get Task",
      description: "Check a task, and optionally wait for it to finish.",
      keyPrefix: "meilisearch_get_task",
      install: "instance",
      docs: { result: "The task." },
      output: taskOutput,
      sample: meilisearchSamples.task,
      config: z.object({ taskUid: z.json().default(""), ...waitConfig }),
      fields: [
        {
          kind: "text",
          name: "taskUid",
          label: "Task UID",
          placeholder: "{{ nodes.meilisearch_add_documents_1.taskUid }}",
        },
        {
          kind: "select",
          name: "wait",
          label: "Wait until it is done",
          help: "The workflow fails if the task failed or was canceled.",
          options: yesNoOptions,
        },
        waitSecondsField,
      ],
      validate: (config) => (isBlank(config.taskUid) ? "Enter a task UID." : null),
      run: async ({ config, installed, http, signal }) => ({
        output: await waitForTask({ http, values: installed }, taskUidOf(config.taskUid), {
          ...waitOptionsOf(config),
          signal,
        }),
      }),
    },
  },
});
