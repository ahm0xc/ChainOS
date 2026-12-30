import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type {
  FieldSpec,
  InstallValues,
  PluginFiles,
  PluginHttp,
  WebhookParseResult,
} from "../contract.ts";
import type { FileValue } from "../files.ts";
import { tokenOf } from "./api.ts";
import { apiBase, callNotion, isRecord, listAll, maxListResults, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  blocksFromJson,
  blocksFromMarkdown,
  blocksFromText,
  plainRichText,
  simplifyBlock,
  textBlockTypes,
} from "./blocks.ts";
import type { TextBlockType } from "./blocks.ts";
import { filterFromPairs, sortsFromPairs } from "./filters.ts";
import { iconOf, idOf, isBlank, limitOf, optionalText, recordOf, requiredText } from "./input.ts";
import {
  appendedBlocksOutput,
  blocksOutputShape,
  databaseOutputShape,
  dataSourceOutputShape,
  dataSourcesOutputShape,
  eventOutput,
  markdownOutput,
  pageOutputShape,
  pagesOutputShape,
  updatedMarkdownOutput,
  userOutputShape,
  usersOutput,
} from "./outputs.ts";
import { propertiesOf, schemaOf, titleNameOf } from "./properties.ts";
import type { PropertyPair, Schema } from "./properties.ts";
import { notionSamples } from "./samples.ts";
import { notionSetup, notionWebhookSetup } from "./setup.ts";
import {
  shapeMarkdown,
  shapeUser,
  simplifyAny,
  simplifyDatabase,
  simplifyDataSource,
} from "./shape.ts";
import {
  containerIdOf,
  eventPatternsOf,
  eventPayloadOf,
  eventPresets,
  isInContainer,
  isSame,
  isVerificationPayload,
  isWantedEvent,
  rejectionOf,
  maxVerificationTokenLength,
  verificationStorageKey,
  verificationOf,
  verificationTokenOf,
} from "./webhook.ts";

type Context = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
};

const defaultLimit = 50;

const maxChildrenPerRequest = 100;
const maxElementsPerRequest = 1000;
// Notion takes 500 KB per request, and this leaves room for what goes around the blocks.
const maxBlockBytesPerRequest = 450_000;
const downloadTotalMultiple = 4;

const outputModes = ["simple", "raw"] as const;

const contentTypes = ["none", "markdown", "text", "json"] as const;

const appendContentTypes = ["markdown", "text", "json"] as const;

const positions = ["end", "start", "after"] as const;

const searchOrders = ["relevance", "newest", "oldest"] as const;

const filterModes = ["none", "conditions", "json"] as const;

const matchModes = ["all", "any"] as const;

const markdownModes = ["replace", "update", "append"] as const;

const choices = ["no", "yes"] as const;

const pairsConfig = z.array(z.object({ key: z.string(), value: z.json() })).default([]);

const limitConfig = z.json().default(String(defaultLimit));

const pageField: FieldSpec = {
  kind: "text",
  name: "page",
  label: "Page",
  placeholder: "https://www.notion.so/My-Page-b4eeb113e118403aa450af65ac25f0b9",
  help: "The link to the page, or its ID.",
};

const blockField: FieldSpec = {
  kind: "text",
  name: "block",
  label: "Block or page",
  placeholder: "https://www.notion.so/My-Page-b4eeb113e118403aa450af65ac25f0b9",
  help: "A page is a block too, so a page link works. For one block inside a page, use ••• then Copy link to block.",
};

const dataSourceField: FieldSpec = {
  kind: "text",
  name: "dataSource",
  label: "Database",
  placeholder: "https://www.notion.so/0fe2f7de558b471eab07e9d871cdf4a9?v=...",
  help: "The link to the database, or a data source ID. When a database holds more than one data source, use the data source ID from Get Database.",
};

const databaseField: FieldSpec = {
  kind: "text",
  name: "database",
  label: "Database",
  placeholder: "https://www.notion.so/0fe2f7de558b471eab07e9d871cdf4a9?v=...",
  help: "The link to the database, or its ID.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const outputField: FieldSpec = {
  kind: "select",
  name: "output",
  label: "Output",
  options: [
    { value: "simple", label: "Simplified" },
    { value: "raw", label: "Everything Notion returns" },
  ],
};

const iconField: FieldSpec = {
  kind: "text",
  name: "icon",
  label: "Icon",
  placeholder: "🚀",
  help: "Optional. An emoji, or the link to an image.",
};

const titleField: FieldSpec = { kind: "text", name: "title", label: "Title" };

const blockTypeOptions: { value: TextBlockType; label: string }[] = [
  { value: "paragraph", label: "Paragraph" },
  { value: "heading_1", label: "Heading 1" },
  { value: "heading_2", label: "Heading 2" },
  { value: "heading_3", label: "Heading 3" },
  { value: "toggle", label: "Toggle" },
  { value: "to_do", label: "To-do" },
  { value: "bulleted_list_item", label: "Bulleted list item" },
  { value: "numbered_list_item", label: "Numbered list item" },
  { value: "quote", label: "Quote" },
  { value: "callout", label: "Callout" },
  { value: "code", label: "Code" },
  { value: "image", label: "Image" },
  { value: "divider", label: "Divider" },
];

function contentFields(withNone: boolean): FieldSpec[] {
  return [
    {
      kind: "select",
      name: "contentType",
      label: "Content",
      options: [
        ...(withNone ? [{ value: "none", label: "No content" }] : []),
        { value: "markdown", label: "Markdown" },
        { value: "text", label: "Blocks of one type" },
        { value: "json", label: "Blocks (JSON)" },
      ],
    },
    {
      kind: "textarea",
      name: "markdown",
      label: "Markdown",
      rows: 6,
      placeholder:
        "## Notes\n- First point\n- [ ] A task\n\n**Bold**, *italic* and [links](https://example.com) work.",
      help: "Headings, lists, to-dos, quotes, code blocks, dividers and images become Notion blocks.",
      showWhen: { field: "contentType", equals: ["markdown"] },
    },
    {
      kind: "select",
      name: "blockType",
      label: "Block type",
      options: blockTypeOptions,
      showWhen: { field: "contentType", equals: ["text"] },
    },
    {
      kind: "textarea",
      name: "text",
      label: "Text",
      rows: 4,
      help: "Each line becomes one block. For to-dos, start a line with [x] to tick it. For images, put one image link per line. A code block takes the whole text.",
      showWhen: { field: "contentType", equals: ["text"] },
    },
    {
      kind: "code",
      language: "json",
      name: "blocksJson",
      label: "Blocks (JSON)",
      placeholder:
        '[{ "type": "paragraph", "paragraph": { "rich_text": [{ "text": { "content": "Hello" } }] } }]',
      help: "A list of Notion block objects, as the Notion API takes them.",
      showWhen: { field: "contentType", equals: ["json"] },
    },
  ];
}

const contentConfig = {
  markdown: z.json().default(""),
  blockType: z.enum(textBlockTypes).default("paragraph"),
  text: z.json().default(""),
  blocksJson: z.json().default(""),
};

const propertiesFields: FieldSpec[] = [
  {
    kind: "pairs",
    name: "properties",
    label: "Properties",
    keyPlaceholder: "Status",
    valuePlaceholder: "In progress",
    help: "The property name, then its value. Separate several options, people, relations or file links with commas. People can be user IDs or emails. Dates take 2026-12-31, 2026-12-31T09:00 or start/end. Checkboxes take yes or no. An empty value clears the property.",
  },
  {
    kind: "code",
    language: "json",
    name: "propertiesJson",
    label: "Properties (JSON)",
    placeholder: '{ "Priority": { "select": { "name": "High" } } }',
    help: "Optional. Property values as the Notion API takes them, for types the list above cannot set. These win over the list.",
  },
  {
    kind: "timezone",
    name: "timeZone",
    label: "Time zone for dates",
    help: "Used for dates with a time and no offset.",
  },
];

const propertiesConfig = {
  properties: pairsConfig,
  propertiesJson: z.json().default(""),
  timeZone: z.string().default("UTC"),
};

const downloadField: FieldSpec = {
  kind: "select",
  name: "downloadFiles",
  label: "Download files",
  options: [
    { value: "no", label: "No" },
    { value: "yes", label: "Yes" },
  ],
  help: "Files uploaded to Notion are added to the output under files, by property name. Links to files hosted elsewhere stay links.",
};

const orderField: FieldSpec = {
  kind: "select",
  name: "order",
  label: "Order",
  options: [
    { value: "relevance", label: "Best match" },
    { value: "newest", label: "Last edited first" },
    { value: "oldest", label: "Last edited last" },
  ],
};

const listDocs =
  "{ count, hasMore, items }. hasMore is true when Notion has more than the most results asked for.";

const simplePageDocs =
  "When Output is Simplified: id, name (the title), url, icon, parent { type, id, databaseId, dataSourceId }, createdTime, lastEditedTime, inTrash and properties, an object of property name to plain value: text for titles, text, selects and statuses, a list of names for multi-selects, { id, name, email } for people, a list of page IDs for relations, a list of links for files, { start, end, time_zone } for dates. With Everything Notion returns, the page object as the Notion API returns it.";

const simpleDataSourceDocs =
  "When Output is Simplified: id, name, url, databaseId, databaseParent, createdTime, lastEditedTime, inTrash and properties, an object of property name to property type. With Everything Notion returns, the data source object with its full property schema.";

const blockDocs =
  "When Output is Simplified: id, type, content (the plain text), hasChildren, parentId, rootId (the block that was asked for), plus checked for to-dos, language for code and url for images, files, embeds and bookmarks. With Everything Notion returns, the block objects as the Notion API returns them.";

const markdownDocs =
  "{ id, markdown, truncated, unknownBlockIds }. truncated is true when the page is too long to return whole. unknownBlockIds lists blocks Notion could not turn into markdown; pass one to Get Block as Markdown to read it.";

function requireField(field: string, label: string) {
  return (config: Record<string, JsonValue>) => (isBlank(config[field]) ? `Enter ${label}.` : null);
}

const requirePage = requireField("page", "a page");

const requireBlock = requireField("block", "a block or page");

const requireDataSource = requireField("dataSource", "a database");

function both(...checks: ((config: Record<string, JsonValue>) => string | null)[]) {
  return (config: Record<string, JsonValue>) => {
    for (const check of checks) {
      const problem = check(config);
      if (problem) return problem;
    }
    return null;
  };
}

function requireContent(config: Record<string, JsonValue>) {
  const type = config.contentType;
  if (type === "markdown" && isBlank(config.markdown)) return "Enter the markdown.";
  if (type === "text" && config.blockType !== "divider" && isBlank(config.text)) {
    return "Enter the text.";
  }
  if (type === "json" && isBlank(config.blocksJson)) return "Enter the blocks.";
  return null;
}

function pairsOf(value: { key: string; value: JsonValue }[]): PropertyPair[] {
  return value.filter((pair) => pair.key.trim());
}

function shapeWith(output: (typeof outputModes)[number], item: JsonValue) {
  return output === "simple" ? simplifyAny(item) : item;
}

function listOutput(
  result: { items: JsonValue[]; hasMore: boolean },
  shape = (item: JsonValue) => item,
) {
  const items = result.items.map(shape);
  return { count: items.length, hasMore: result.hasMore, items };
}

function blocksOf(config: {
  contentType: string;
  markdown: JsonValue;
  blockType: TextBlockType;
  text: JsonValue;
  blocksJson: JsonValue;
}): JsonRecord[] {
  if (config.contentType === "markdown")
    return blocksFromMarkdown(optionalText(config.markdown) ?? "");
  if (config.contentType === "text")
    return blocksFromText(optionalText(config.text) ?? "", config.blockType);
  if (config.contentType === "json") return blocksFromJson(config.blocksJson);
  return [];
}

function elementCountOf(block: JsonValue): number {
  if (!isRecord(block)) return 1;
  const body = block[stringOf(block.type) ?? ""];
  const children = isRecord(body) && Array.isArray(body.children) ? body.children : [];
  return children.reduce<number>((total, child) => total + elementCountOf(child), 1);
}

function batchesOf(blocks: JsonRecord[]) {
  const batches: JsonRecord[][] = [];
  let batch: JsonRecord[] = [];
  let elements = 0;
  let bytes = 0;
  for (const block of blocks) {
    const count = elementCountOf(block);
    const size = new TextEncoder().encode(JSON.stringify(block)).byteLength;
    const isFull =
      batch.length >= maxChildrenPerRequest ||
      elements + count > maxElementsPerRequest ||
      bytes + size > maxBlockBytesPerRequest;
    if (batch.length > 0 && isFull) {
      batches.push(batch);
      batch = [];
      elements = 0;
      bytes = 0;
    }
    batch.push(block);
    elements += count;
    bytes += size;
  }
  if (batch.length > 0) batches.push(batch);
  return batches;
}

async function appendChildren(
  context: Context,
  parentId: string,
  blocks: JsonRecord[],
  position: JsonRecord | null,
) {
  const results: JsonValue[] = [];
  let next = position;
  for (const chunk of batchesOf(blocks)) {
    const body = await callNotion({
      http: context.http,
      values: context.installed,
      signal: context.signal,
      missing: "that block or page",
      request: {
        method: "PATCH",
        url: `${apiBase}/blocks/${parentId}/children`,
        json: { children: chunk, ...(next ? { position: next } : {}) },
      },
    });
    const added = isRecord(body) && Array.isArray(body.results) ? body.results : [];
    results.push(...added);
    const last = added[added.length - 1];
    const lastId = isRecord(last) ? stringOf(last.id) : null;
    next = lastId ? { type: "after_block", after_block: { id: lastId } } : null;
  }
  return results;
}

function userLookupOf(context: Context) {
  let users: Promise<JsonValue[]> | null = null;
  return async (email: string) => {
    users ??= listAll({
      http: context.http,
      values: context.installed,
      signal: context.signal,
      max: maxListResults,
      request: { url: `${apiBase}/users` },
    }).then((result) => result.items);
    const wanted = email.trim().toLowerCase();
    const found = (await users).find(
      (user) =>
        isRecord(user) &&
        isRecord(user.person) &&
        stringOf(user.person.email)?.toLowerCase() === wanted,
    );
    const id = isRecord(found) ? stringOf(found.id) : null;
    if (!id) {
      throw new Error(
        `No one in the workspace has the email ${email}, or the integration cannot read emails. Use the user ID instead.`,
      );
    }
    return id;
  };
}

async function resolveDataSource(context: Context, value: JsonValue) {
  const id = idOf(value, "data source");
  const call = { http: context.http, values: context.installed, signal: context.signal };
  const direct = await callNotion({
    ...call,
    missingStatuses: [400, 404],
    request: { url: `${apiBase}/data_sources/${id}` },
  });
  if (direct !== null) return { id, source: direct };
  const database = await callNotion({
    ...call,
    missing: "that database or data source",
    request: { url: `${apiBase}/databases/${id}` },
  });
  const sources =
    isRecord(database) && Array.isArray(database.data_sources) ? database.data_sources : [];
  if (sources.length === 0) throw new Error("That database has no data sources.");
  if (sources.length > 1) {
    const names = sources
      .map((source) =>
        isRecord(source) ? `${stringOf(source.name) ?? "Untitled"} (${stringOf(source.id)})` : "",
      )
      .join(", ");
    throw new Error(
      `That database holds more than one data source. Enter the ID of the one to use: ${names}.`,
    );
  }
  const sourceId = isRecord(sources[0]) ? stringOf(sources[0].id) : null;
  if (!sourceId) throw new Error("Notion did not return the data source of that database.");
  const source = await callNotion({
    ...call,
    missing: "the data source of that database",
    request: { url: `${apiBase}/data_sources/${sourceId}` },
  });
  return { id: sourceId, source };
}

async function writtenProperties(
  context: Context,
  config: {
    properties: { key: string; value: JsonValue }[];
    propertiesJson: JsonValue;
    timeZone: string;
  },
  schema: Schema,
) {
  const properties = await propertiesOf(pairsOf(config.properties), schema, {
    timeZone: config.timeZone.trim() || null,
    lookup: userLookupOf(context),
  });
  return { ...properties, ...recordOf(config.propertiesJson, "Properties (JSON)") };
}

type DownloadBudget = { used: number; max: number };

function downloadBudgetOf(maxFileBytes: number): DownloadBudget {
  return { used: 0, max: maxFileBytes * downloadTotalMultiple };
}

async function downloadedFiles(
  context: Context & { files: PluginFiles },
  page: JsonValue,
  budget: DownloadBudget,
): Promise<Record<string, FileValue[]>> {
  const downloaded: Record<string, FileValue[]> = {};
  if (!isRecord(page) || !isRecord(page.properties)) return downloaded;
  for (const [name, property] of Object.entries(page.properties)) {
    if (!isRecord(property) || property.type !== "files" || !Array.isArray(property.files))
      continue;
    for (const file of property.files) {
      if (!isRecord(file) || file.type !== "file" || !isRecord(file.file)) continue;
      const url = stringOf(file.file.url);
      if (!url) continue;
      const response = await context.http.downloadFile(
        { url, timeoutMs: 60_000 },
        { name: stringOf(file.name) ?? "file" },
      );
      if (response.status >= 400 || !response.file) {
        throw new Error(
          `Notion could not send the file ${stringOf(file.name) ?? ""} (status ${response.status}).`,
        );
      }
      budget.used += response.file.size;
      if (budget.used > budget.max) {
        throw new Error(
          `The files are larger than ${Math.round(budget.max / 1024 / 1024)} MB together, which is the most one step can download here. Read fewer pages, or turn off Download files.`,
        );
      }
      (downloaded[name] ??= []).push(response.file);
    }
  }
  return downloaded;
}

async function pageOutput(
  context: Context & { files: PluginFiles },
  page: JsonValue,
  options: {
    output: (typeof outputModes)[number];
    download: boolean;
    budget: DownloadBudget;
  },
): Promise<JsonValue> {
  const shaped = shapeWith(options.output, page);
  if (!options.download || !isRecord(shaped)) return shaped;
  return { ...shaped, files: await downloadedFiles(context, page, options.budget) };
}

async function collectBlocks(
  context: Context,
  rootId: string,
  options: { max: number; nested: boolean },
) {
  const items: JsonValue[] = [];
  let hasMore = false;
  async function walk(parentId: string) {
    const result = await listAll({
      http: context.http,
      values: context.installed,
      signal: context.signal,
      missing: "that block or page",
      max: options.max - items.length + 1,
      request: { url: `${apiBase}/blocks/${parentId}/children` },
    });
    if (result.hasMore) hasMore = true;
    for (const block of result.items) {
      if (items.length >= options.max) {
        hasMore = true;
        return;
      }
      items.push(block);
      const skip = ["child_page", "child_database", "unsupported"];
      if (
        options.nested &&
        isRecord(block) &&
        block.has_children === true &&
        typeof block.id === "string" &&
        !skip.includes(String(block.type))
      ) {
        await walk(block.id);
      }
    }
  }
  await walk(rootId);
  return { items: items.slice(0, options.max), hasMore };
}

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function searchBody(
  kind: "page" | "data_source",
  text: JsonValue,
  order: (typeof searchOrders)[number],
) {
  const query = optionalText(text);
  return {
    filter: { property: "object", value: kind },
    ...(query ? { query } : {}),
    ...(order === "relevance"
      ? {}
      : {
          sort: {
            timestamp: "last_edited_time",
            direction: order === "newest" ? "descending" : "ascending",
          },
        }),
  };
}

export const notionPlugin = definePlugin({
  id: "notion",
  name: "Notion",
  description:
    "Create and update pages and database entries, read and add blocks, search the workspace, and react to changes.",
  icon: "NotionLogo",
  hosts: [
    "api.notion.com",
    "*.amazonaws.com",
    "*.notion.so",
    "*.notion.com",
    "*.notion-static.com",
  ],
  installs: {
    token: {
      httpAuth: ({ values }) => ({
        headers: { Authorization: `Bearer ${tokenOf(values)}` },
        hosts: ["api.notion.com"],
      }),
      label: "Notion workspace",
      description: "Update pages and databases, and add blocks, in one Notion workspace.",
      setupGuide: "/plugins/notion/#set-up-an-integration",
      setup: notionSetup,
      fields: [
        {
          kind: "secret",
          name: "token",
          label: "Internal integration secret",
          placeholder: "ntn_...",
        },
      ],
      test: async ({ values, http, signal }) => {
        const body = await callNotion({
          http,
          values,
          signal,
          request: { url: `${apiBase}/users/me` },
        });
        const name = isRecord(body) ? stringOf(body.name) : null;
        const workspace =
          isRecord(body) && isRecord(body.bot) ? stringOf(body.bot.workspace_name) : null;
        if (name && workspace) return `Connected to ${workspace} as ${name}.`;
        return workspace ? `Connected to ${workspace}.` : "Connected to Notion.";
      },
    },
    webhook: {
      label: "Notion webhook",
      description:
        "Lets the Notion Event trigger receive events from one Notion webhook subscription.",
      setupGuide: "/plugins/notion/#set-up-a-webhook",
      setup: notionWebhookSetup,
      fields: [
        {
          kind: "secret",
          name: "verificationToken",
          label: "Verification token",
          placeholder: "secret_...",
          optional: true,
        },
      ],
      test: async ({ values }) =>
        verificationTokenOf(values)
          ? "The token is saved. It is checked for real when the first event arrives."
          : "No token yet. Events are refused until a plugin with the verification token is picked in the trigger.",
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Notion Event",
      description:
        "Start the workflow when a page is created or changed, a database changes, or someone comments.",
      keyPrefix: "notion_event",
      install: "webhook",
      docs: {
        result: `{ event, id, timestamp, entityId, entityType, workspaceId, workspaceName, subscriptionId, authors, attemptNumber, data, payload }. event is the Notion event type, such as page.created, page.properties_updated or comment.created. entityId is the page, database, data source or comment the event is about, and entityType says which. data holds details such as data.parent and data.updated_properties. Notion events say what changed, not the new values, so use Get Database Page or Get Page as Markdown to read them. payload is the full Notion payload. The request Notion sends to verify a subscription starts no run: while the plugin has no token, the token is saved in the project's Storage under notion:${verificationStorageKey}. Notion can send an event twice, so use id to skip repeats.`,
      },
      output: eventOutput,
      sample: notionSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("all"),
        customEvents: z.json().default(""),
        database: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          options: [
            { value: "all", label: "Every event in the subscription" },
            { value: "pages", label: "Any page event" },
            { value: "page_created", label: "Page created" },
            { value: "page_changed", label: "Page content or properties changed" },
            { value: "data_sources", label: "Data source events" },
            { value: "databases", label: "Database events" },
            { value: "comments", label: "Comments" },
            { value: "custom", label: "A list of events" },
          ],
          help: "Notion only sends the events chosen on the subscription, so choose them there too.",
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event types",
          rows: 3,
          placeholder: "page.created\npage.deleted\ncomment.*",
          help: "One Notion event type per line. End with .* for every event of a kind.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          kind: "text",
          name: "database",
          label: "Only this database",
          placeholder: "https://www.notion.so/0fe2f7de558b471eab07e9d871cdf4a9?v=...",
          help: "Optional. Run only for pages in this database, or for events on the database itself. Takes the database link, or a database or data source ID.",
        },
      ],
      validate: (config) =>
        config.events === "custom" && isBlank(config.customEvents)
          ? "Enter at least one event."
          : null,
      method: () => "POST",
      continues: (payload) => !isVerificationPayload(payload),
      parse: async ({ request, config, installed }) => {
        const token = verificationTokenOf(installed);
        const verification = verificationOf(request.body);
        if (verification !== null) {
          if (token) {
            return isSame(verification, token)
              ? answerOf(200, { ok: true })
              : answerOf(401, {
                  error:
                    "This Notion webhook plugin already has another verification token. Clear the token in the plugin to verify a new subscription.",
                });
          }
          if (verification.length > maxVerificationTokenLength) {
            throw new Error("The verification token is too long to be one from Notion.");
          }
          return {
            response: { status: 200, headers: {}, body: { ok: true } },
            store: { key: verificationStorageKey, value: verification },
          };
        }
        if (!token) {
          return answerOf(401, {
            error: "Paste the verification token into the Notion webhook plugin first.",
          });
        }
        const rejection = await rejectionOf(request, token);
        if (rejection) return answerOf(401, { error: rejection });
        const type = isRecord(request.body) ? stringOf(request.body.type) : null;
        const wanted =
          isWantedEvent(type, eventPatternsOf(config.events, config.customEvents)) &&
          isInContainer(request.body, containerIdOf(config.database));
        if (!wanted) return answerOf(200, { skipped: true });
        return { payload: eventPayloadOf(request.body) };
      },
    },
  },
  actions: {
    append_blocks: {
      label: "Append Blocks",
      description: "Add blocks to a page, or inside another block.",
      keyPrefix: "appended_blocks",
      install: "token",
      docs: {
        result:
          "{ count, items }. items are the blocks that were added, as the Notion API returns them, with id and type. Notion takes up to 100 blocks per request, so longer content is sent in several requests in order. Nested list items go up to two levels deep.",
      },
      output: appendedBlocksOutput,
      sample: notionSamples.append_blocks,
      config: z.object({
        block: z.json().default(""),
        contentType: z.enum(appendContentTypes).default("markdown"),
        ...contentConfig,
        position: z.enum(positions).default("end"),
        afterBlock: z.json().default(""),
      }),
      fields: [
        blockField,
        ...contentFields(false),
        {
          kind: "select",
          name: "position",
          label: "Where",
          options: [
            { value: "end", label: "At the end" },
            { value: "start", label: "At the start" },
            { value: "after", label: "After a block" },
          ],
        },
        {
          kind: "text",
          name: "afterBlock",
          label: "After this block",
          placeholder: "https://www.notion.so/My-Page-b4eeb113...#c44444444444bbbbb4d32fdfdd84e",
          help: "The link to the block, or its ID. It must be a direct child of the block or page above.",
          showWhen: { field: "position", equals: ["after"] },
        },
      ],
      validate: both(requireBlock, requireContent, (config) =>
        config.position === "after" && isBlank(config.afterBlock)
          ? "Enter the block to add after."
          : null,
      ),
      run: async ({ config, installed, http, signal }) => {
        const parentId = idOf(config.block, "block");
        const blocks = blocksOf(config);
        if (blocks.length === 0) throw new Error("There are no blocks to add.");
        const position: JsonRecord | null =
          config.position === "start"
            ? { type: "start" }
            : config.position === "after"
              ? { type: "after_block", after_block: { id: idOf(config.afterBlock, "block") } }
              : null;
        const items = await appendChildren({ http, installed, signal }, parentId, blocks, position);
        return { output: { count: items.length, items } };
      },
    },
    get_blocks: {
      label: "Get Child Blocks",
      description: "Read the blocks inside a page or block.",
      keyPrefix: "blocks",
      install: "token",
      docs: { result: `${listDocs} ${blockDocs}` },
      output: blocksOutputShape,
      sample: notionSamples.get_blocks,
      config: z.object({
        block: z.json().default(""),
        nested: z.enum(choices).default("no"),
        limit: limitConfig,
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [
        blockField,
        {
          kind: "select",
          name: "nested",
          label: "Include nested blocks",
          options: [
            { value: "no", label: "No, only the direct children" },
            { value: "yes", label: "Yes, every level" },
          ],
          help: "Nested blocks follow their parent in the list. Child pages and databases are not opened.",
        },
        limitField,
        outputField,
      ],
      validate: requireBlock,
      run: async ({ config, installed, http, signal }) => {
        const rootId = idOf(config.block, "block");
        const result = await collectBlocks({ http, installed, signal }, rootId, {
          max: limitOf(config.limit, defaultLimit),
          nested: config.nested === "yes",
        });
        return {
          output: listOutput(result, (item) =>
            config.output === "simple" ? simplifyBlock(item, rootId) : item,
          ),
        };
      },
    },
    get_block_markdown: {
      label: "Get Block as Markdown",
      description: "Read a block or page and everything in it as markdown.",
      keyPrefix: "block_markdown",
      install: "token",
      docs: { result: markdownDocs },
      output: markdownOutput,
      sample: notionSamples.get_block_markdown,
      config: z.object({
        block: z.json().default(""),
        includeTranscript: z.enum(choices).default("no"),
      }),
      fields: [
        blockField,
        {
          kind: "select",
          name: "includeTranscript",
          label: "Include meeting transcripts",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes" },
          ],
        },
      ],
      validate: requireBlock,
      run: async ({ config, installed, http, signal }) => {
        const body = await callNotion({
          http,
          values: installed,
          signal,
          missing: "that block or page",
          request: {
            url: `${apiBase}/pages/${idOf(config.block, "block")}/markdown`,
            query: config.includeTranscript === "yes" ? { include_transcript: "true" } : {},
          },
        });
        return { output: shapeMarkdown(body) };
      },
    },
    get_data_source: {
      label: "Get Data Source",
      description: "Look up a database's data source and its properties.",
      keyPrefix: "data_source",
      install: "token",
      docs: { result: simpleDataSourceDocs },
      output: dataSourceOutputShape,
      sample: notionSamples.get_data_source,
      config: z.object({
        dataSource: z.json().default(""),
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [dataSourceField, outputField],
      validate: requireDataSource,
      run: async ({ config, installed, http, signal }) => {
        const { source } = await resolveDataSource({ http, installed, signal }, config.dataSource);
        return { output: config.output === "simple" ? simplifyDataSource(source) : source };
      },
    },
    search_data_sources: {
      label: "Search Data Sources",
      description: "Find databases the integration can reach by their title.",
      keyPrefix: "data_sources",
      install: "token",
      docs: {
        result: `${listDocs} Each item is a data source as returned by Get Data Source. A database with several data sources appears once for each.`,
      },
      output: dataSourcesOutputShape,
      sample: notionSamples.search_data_sources,
      config: z.object({
        query: z.json().default(""),
        order: z.enum(searchOrders).default("relevance"),
        limit: limitConfig,
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Search text",
          help: "Optional. Leave empty to list every database the integration can reach.",
        },
        orderField,
        limitField,
        outputField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const result = await listAll({
          http,
          values: installed,
          signal,
          max: limitOf(config.limit, defaultLimit),
          request: {
            method: "POST",
            url: `${apiBase}/search`,
            json: searchBody("data_source", config.query, config.order),
          },
        });
        return { output: listOutput(result, (item) => shapeWith(config.output, item)) };
      },
    },
    get_database: {
      label: "Get Database",
      description: "Look up a database and the data sources it holds.",
      keyPrefix: "database",
      install: "token",
      docs: {
        result:
          "When Output is Simplified: id, name, url, icon, isInline, parent, createdTime, lastEditedTime, inTrash and dataSources [{ id, name }]. Use Get Data Source for the properties. With Everything Notion returns, the database object as the Notion API returns it.",
      },
      output: databaseOutputShape,
      sample: notionSamples.get_database,
      config: z.object({
        database: z.json().default(""),
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [databaseField, outputField],
      validate: requireField("database", "a database"),
      run: async ({ config, installed, http, signal }) => {
        const body = await callNotion({
          http,
          values: installed,
          signal,
          missing: "that database",
          request: { url: `${apiBase}/databases/${idOf(config.database, "database")}` },
        });
        return { output: config.output === "simple" ? simplifyDatabase(body) : body };
      },
    },
    create_database_page: {
      label: "Create Database Page",
      description: "Add an entry to a database, with its properties and content.",
      keyPrefix: "new_database_page",
      install: "token",
      docs: { result: `The new page. ${simplePageDocs}` },
      output: pageOutputShape,
      sample: notionSamples.create_database_page,
      config: z.object({
        dataSource: z.json().default(""),
        title: z.json().default(""),
        ...propertiesConfig,
        contentType: z.enum(contentTypes).default("none"),
        ...contentConfig,
        icon: z.json().default(""),
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [
        dataSourceField,
        { ...titleField, help: "Optional when the title is set in Properties." },
        ...propertiesFields,
        ...contentFields(true),
        iconField,
        outputField,
      ],
      validate: both(requireDataSource, requireContent),
      run: async ({ config, installed, http, signal }) => {
        const context = { http, installed, signal };
        const { id, source } = await resolveDataSource(context, config.dataSource);
        const schema = schemaOf(isRecord(source) ? source.properties : null);
        const properties = await writtenProperties(context, config, schema);
        const title = optionalText(config.title);
        const titleName = titleNameOf(schema);
        if (title && titleName && properties[titleName] === undefined) {
          properties[titleName] = { title: plainRichText(title) };
        }
        const page = await createPage(context, {
          parent: { type: "data_source_id", data_source_id: id },
          properties,
          config,
        });
        return { output: shapeWith(config.output, page) };
      },
    },
    get_database_page: {
      label: "Get Database Page",
      description: "Look up a database entry with all its properties.",
      keyPrefix: "database_page",
      install: "token",
      docs: {
        result: `${simplePageDocs} With Download files, files holds the downloaded files by property name.`,
      },
      output: pageOutputShape,
      sample: notionSamples.get_database_page,
      config: z.object({
        page: z.json().default(""),
        downloadFiles: z.enum(choices).default("no"),
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [pageField, downloadField, outputField],
      validate: requirePage,
      run: async ({ config, installed, http, signal, files, limits }) => {
        const page = await callNotion({
          http,
          values: installed,
          signal,
          missing: "that page",
          request: { url: `${apiBase}/pages/${idOf(config.page, "page")}` },
        });
        return {
          output: await pageOutput({ http, installed, signal, files }, page, {
            output: config.output,
            download: config.downloadFiles === "yes",
            budget: downloadBudgetOf(limits.maxFileBytes),
          }),
        };
      },
    },
    find_database_pages: {
      label: "Get Many Database Pages",
      description: "List the entries of a database, with filters and sorting.",
      keyPrefix: "database_pages",
      install: "token",
      docs: {
        result: `${listDocs} Each item is a page as returned by Get Database Page.`,
      },
      output: pagesOutputShape,
      sample: notionSamples.find_database_pages,
      config: z.object({
        dataSource: z.json().default(""),
        filterMode: z.enum(filterModes).default("none"),
        match: z.enum(matchModes).default("all"),
        conditions: pairsConfig,
        filterJson: z.json().default(""),
        sorts: pairsConfig,
        limit: limitConfig,
        downloadFiles: z.enum(choices).default("no"),
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [
        dataSourceField,
        {
          kind: "select",
          name: "filterMode",
          label: "Filter",
          options: [
            { value: "none", label: "Every entry" },
            { value: "conditions", label: "Entries that match conditions" },
            { value: "json", label: "A Notion filter (JSON)" },
          ],
        },
        {
          kind: "select",
          name: "match",
          label: "Match",
          options: [
            { value: "all", label: "All conditions" },
            { value: "any", label: "Any condition" },
          ],
          showWhen: { field: "filterMode", equals: ["conditions"] },
        },
        {
          kind: "pairs",
          name: "conditions",
          label: "Conditions",
          keyPlaceholder: "Status",
          valuePlaceholder: "equals Done",
          help: "The property name, then a condition and its value, such as equals Done, contains urgent, > 5, before 2026-12-31, is empty or past week. Use created_time or last_edited_time for when entries were made or changed. People take a user ID, an email or me.",
          showWhen: { field: "filterMode", equals: ["conditions"] },
        },
        {
          kind: "code",
          language: "json",
          name: "filterJson",
          label: "Filter (JSON)",
          placeholder: '{ "property": "Done", "checkbox": { "equals": true } }',
          help: "A filter object as the Notion API takes it, including and and or groups.",
          showWhen: { field: "filterMode", equals: ["json"] },
        },
        {
          kind: "pairs",
          name: "sorts",
          label: "Sort",
          keyPlaceholder: "Due date",
          valuePlaceholder: "ascending",
          help: "Optional. The property name, or created_time or last_edited_time, then ascending or descending. The first one wins ties last.",
        },
        limitField,
        downloadField,
        outputField,
      ],
      validate: both(requireDataSource, (config) => {
        if (config.filterMode === "json" && isBlank(config.filterJson)) return "Enter the filter.";
        if (
          config.filterMode === "conditions" &&
          (!Array.isArray(config.conditions) || config.conditions.length === 0)
        ) {
          return "Add at least one condition.";
        }
        return null;
      }),
      run: async ({ config, installed, http, signal, files, limits }) => {
        const context = { http, installed, signal };
        const { id, source } = await resolveDataSource(context, config.dataSource);
        const schema = schemaOf(isRecord(source) ? source.properties : null);
        const filter =
          config.filterMode === "conditions"
            ? await filterFromPairs(
                pairsOf(config.conditions),
                config.match,
                schema,
                userLookupOf(context),
              )
            : config.filterMode === "json"
              ? recordOf(config.filterJson, "Filter (JSON)")
              : null;
        const sorts = sortsFromPairs(pairsOf(config.sorts), schema);
        const result = await listAll({
          http,
          values: installed,
          signal,
          missing: "that data source",
          max: limitOf(config.limit, defaultLimit),
          request: {
            method: "POST",
            url: `${apiBase}/data_sources/${id}/query`,
            json: { ...(filter ? { filter } : {}), ...(sorts.length > 0 ? { sorts } : {}) },
          },
        });
        const items: JsonValue[] = [];
        const budget = downloadBudgetOf(limits.maxFileBytes);
        for (const page of result.items) {
          items.push(
            await pageOutput({ ...context, files }, page, {
              output: config.output,
              download: config.downloadFiles === "yes",
              budget,
            }),
          );
        }
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    update_database_page: {
      label: "Update Database Page",
      description: "Change the properties or icon of a database entry.",
      keyPrefix: "updated_database_page",
      install: "token",
      docs: {
        result: `The page after the change. ${simplePageDocs} Properties left out stay as they are.`,
      },
      output: pageOutputShape,
      sample: notionSamples.update_database_page,
      config: z.object({
        page: z.json().default(""),
        ...propertiesConfig,
        icon: z.json().default(""),
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [pageField, ...propertiesFields, iconField, outputField],
      validate: both(requirePage, (config) =>
        (Array.isArray(config.properties) && config.properties.length > 0) ||
        !isBlank(config.propertiesJson) ||
        !isBlank(config.icon)
          ? null
          : "Add a property or an icon to change.",
      ),
      run: async ({ config, installed, http, signal }) => {
        const context = { http, installed, signal };
        const pageId = idOf(config.page, "page");
        let properties: JsonRecord = {};
        if (pairsOf(config.properties).length > 0) {
          const current = await callNotion({
            http,
            values: installed,
            signal,
            missing: "that page",
            request: { url: `${apiBase}/pages/${pageId}` },
          });
          properties = await writtenProperties(
            context,
            config,
            schemaOf(isRecord(current) ? current.properties : null),
          );
        } else {
          properties = recordOf(config.propertiesJson, "Properties (JSON)") ?? {};
        }
        const icon = iconOf(config.icon);
        const body = await callNotion({
          http,
          values: installed,
          signal,
          missing: "that page",
          request: {
            method: "PATCH",
            url: `${apiBase}/pages/${pageId}`,
            json: { properties, ...(icon ? { icon } : {}) },
          },
        });
        return { output: shapeWith(config.output, body) };
      },
    },
    create_page: {
      label: "Create Page",
      description: "Add a page inside another page.",
      keyPrefix: "new_page",
      install: "token",
      docs: { result: `The new page. ${simplePageDocs}` },
      output: pageOutputShape,
      sample: notionSamples.create_page,
      config: z.object({
        page: z.json().default(""),
        title: z.json().default(""),
        contentType: z.enum(contentTypes).default("markdown"),
        ...contentConfig,
        icon: z.json().default(""),
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [
        {
          ...pageField,
          label: "Parent page",
          help: "The link to the page to put the new page in, or its ID.",
        },
        titleField,
        ...contentFields(true),
        iconField,
        outputField,
      ],
      validate: both(requirePage, requireField("title", "a title"), requireContent),
      run: async ({ config, installed, http, signal }) => {
        const page = await createPage(
          { http, installed, signal },
          {
            parent: { type: "page_id", page_id: idOf(config.page, "page") },
            properties: {
              title: { title: plainRichText(requiredText(config.title, "a title")) },
            },
            config,
          },
        );
        return { output: shapeWith(config.output, page) };
      },
    },
    archive_page: {
      label: "Archive Page",
      description: "Move a page to the trash, where it can be restored from Notion.",
      keyPrefix: "archived_page",
      install: "token",
      docs: { result: `The page, now with inTrash set to true. ${simplePageDocs}` },
      output: pageOutputShape,
      sample: notionSamples.archive_page,
      config: z.object({
        page: z.json().default(""),
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [pageField, outputField],
      validate: requirePage,
      run: async ({ config, installed, http, signal }) => {
        const body = await callNotion({
          http,
          values: installed,
          signal,
          missing: "that page",
          request: {
            method: "PATCH",
            url: `${apiBase}/pages/${idOf(config.page, "page")}`,
            json: { in_trash: true },
          },
        });
        return { output: shapeWith(config.output, body) };
      },
    },
    search_pages: {
      label: "Search Pages",
      description: "Find pages the integration can reach by their title.",
      keyPrefix: "pages",
      install: "token",
      docs: { result: `${listDocs} Each item is a page as returned by Get Database Page.` },
      output: pagesOutputShape,
      sample: notionSamples.search_pages,
      config: z.object({
        query: z.json().default(""),
        order: z.enum(searchOrders).default("relevance"),
        limit: limitConfig,
        output: z.enum(outputModes).default("simple"),
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Search text",
          help: "Optional. Leave empty to list every page the integration can reach.",
        },
        orderField,
        limitField,
        outputField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const result = await listAll({
          http,
          values: installed,
          signal,
          max: limitOf(config.limit, defaultLimit),
          request: {
            method: "POST",
            url: `${apiBase}/search`,
            json: searchBody("page", config.query, config.order),
          },
        });
        return { output: listOutput(result, (item) => shapeWith(config.output, item)) };
      },
    },
    get_page_markdown: {
      label: "Get Page as Markdown",
      description: "Read the content of a page as markdown.",
      keyPrefix: "page_markdown",
      install: "token",
      docs: { result: markdownDocs },
      output: markdownOutput,
      sample: notionSamples.get_page_markdown,
      config: z.object({
        page: z.json().default(""),
        includeTranscript: z.enum(choices).default("no"),
      }),
      fields: [
        pageField,
        {
          kind: "select",
          name: "includeTranscript",
          label: "Include meeting transcripts",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes" },
          ],
        },
      ],
      validate: requirePage,
      run: async ({ config, installed, http, signal }) => {
        const body = await callNotion({
          http,
          values: installed,
          signal,
          missing: "that page",
          request: {
            url: `${apiBase}/pages/${idOf(config.page, "page")}/markdown`,
            query: config.includeTranscript === "yes" ? { include_transcript: "true" } : {},
          },
        });
        return { output: shapeMarkdown(body) };
      },
    },
    update_page_markdown: {
      label: "Update Page Markdown",
      description: "Replace a page's content, swap parts of it, or add to the end, using markdown.",
      keyPrefix: "updated_page_markdown",
      install: "token",
      docs: {
        result: `${markdownDocs} When Notion applies a large change in the background it returns { status, statusUrl } instead.`,
      },
      output: updatedMarkdownOutput,
      sample: notionSamples.update_page_markdown,
      config: z.object({
        page: z.json().default(""),
        mode: z.enum(markdownModes).default("replace"),
        markdown: z.json().default(""),
        updates: pairsConfig,
        replaceAll: z.enum(choices).default("no"),
        allowDeleting: z.enum(choices).default("no"),
      }),
      fields: [
        pageField,
        {
          kind: "select",
          name: "mode",
          label: "Change",
          options: [
            { value: "replace", label: "Replace all content" },
            { value: "update", label: "Find and replace text" },
            { value: "append", label: "Add to the end" },
          ],
        },
        {
          kind: "textarea",
          name: "markdown",
          label: "Markdown",
          rows: 6,
          showWhen: { field: "mode", equals: ["replace", "append"] },
        },
        {
          kind: "pairs",
          name: "updates",
          label: "Replacements",
          keyPlaceholder: "Old text",
          valuePlaceholder: "New text",
          help: "The markdown to find, then what to put in its place. Up to 100.",
          showWhen: { field: "mode", equals: ["update"] },
        },
        {
          kind: "select",
          name: "replaceAll",
          label: "When the text appears more than once",
          options: [
            { value: "no", label: "Stop with an error" },
            { value: "yes", label: "Replace every match" },
          ],
          showWhen: { field: "mode", equals: ["update"] },
        },
        {
          kind: "select",
          name: "allowDeleting",
          label: "Allow removing child pages and databases",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes" },
          ],
          help: "Notion refuses a change that would remove a child page or database unless this is on.",
          showWhen: { field: "mode", equals: ["replace", "update"] },
        },
      ],
      validate: both(requirePage, (config) => {
        if (config.mode === "update") {
          return Array.isArray(config.updates) && config.updates.length > 0
            ? null
            : "Add at least one replacement.";
        }
        return config.mode === "append" && isBlank(config.markdown) ? "Enter the markdown." : null;
      }),
      run: async ({ config, installed, http, signal }) => {
        const allow: JsonRecord =
          config.allowDeleting === "yes" ? { allow_deleting_content: true } : {};
        const markdown = textOf(config.markdown ?? "");
        const updates = pairsOf(config.updates);
        if (config.mode === "update" && updates.length === 0)
          throw new Error("Add at least one replacement.");
        const json: JsonRecord =
          config.mode === "replace"
            ? { type: "replace_content", replace_content: { new_str: markdown, ...allow } }
            : config.mode === "append"
              ? { type: "insert_content", insert_content: { content: markdown } }
              : {
                  type: "update_content",
                  update_content: {
                    content_updates: updates.map((pair) => ({
                      old_str: pair.key,
                      new_str: textOf(pair.value ?? ""),
                      ...(config.replaceAll === "yes" ? { replace_all_matches: true } : {}),
                    })),
                    ...allow,
                  },
                };
        const body = await callNotion({
          http,
          values: installed,
          signal,
          missing: "that page",
          request: {
            method: "PATCH",
            url: `${apiBase}/pages/${idOf(config.page, "page")}/markdown`,
            json,
          },
        });
        if (isRecord(body) && body.object === "async_task") {
          return { output: { status: body.status ?? null, statusUrl: body.status_url ?? null } };
        }
        return { output: shapeMarkdown(body) };
      },
    },
    get_user: {
      label: "Get User",
      description: "Look up a person or bot in the workspace.",
      keyPrefix: "user",
      install: "token",
      docs: {
        result:
          "{ id, type, name, avatarUrl, email, workspaceName }. type is person or bot. email is null unless the integration can read email addresses.",
      },
      output: userOutputShape,
      sample: notionSamples.get_user,
      config: z.object({ user: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "user",
          label: "User ID",
          placeholder: "{{ trigger.authors[0].id }}",
        },
      ],
      validate: requireField("user", "a user ID"),
      run: async ({ config, installed, http, signal }) => {
        const body = await callNotion({
          http,
          values: installed,
          signal,
          missing: "that user",
          request: { url: `${apiBase}/users/${idOf(config.user, "user")}` },
        });
        return { output: shapeUser(body) };
      },
    },
    get_users: {
      label: "Get Many Users",
      description: "List the people and bots in the workspace.",
      keyPrefix: "users",
      install: "token",
      docs: {
        result: `${listDocs} Each item is a user as returned by Get User. Guests are left out.`,
      },
      output: usersOutput,
      sample: notionSamples.get_users,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, installed, http, signal }) => {
        const result = await listAll({
          http,
          values: installed,
          signal,
          max: limitOf(config.limit, defaultLimit),
          request: { url: `${apiBase}/users` },
        });
        return { output: listOutput(result, shapeUser) };
      },
    },
  },
});

async function createPage(
  context: Context,
  input: {
    parent: JsonRecord;
    properties: JsonRecord;
    config: {
      contentType: string;
      markdown: JsonValue;
      blockType: TextBlockType;
      text: JsonValue;
      blocksJson: JsonValue;
      icon: JsonValue;
    };
  },
) {
  const { config } = input;
  const icon = iconOf(config.icon);
  const markdown = config.contentType === "markdown" ? (optionalText(config.markdown) ?? "") : null;
  const blocks = markdown === null ? blocksOf(config) : [];
  const [first = [], ...rest] = batchesOf(blocks);
  const page = await callNotion({
    http: context.http,
    values: context.installed,
    signal: context.signal,
    missing: "the parent page or database",
    request: {
      method: "POST",
      url: `${apiBase}/pages`,
      json: {
        parent: input.parent,
        properties: input.properties,
        ...(icon ? { icon } : {}),
        ...(markdown !== null ? { markdown } : first.length > 0 ? { children: first } : {}),
      },
    },
  });
  const pageId = isRecord(page) ? stringOf(page.id) : null;
  if (pageId && rest.length > 0) await appendChildren(context, pageId, rest.flat(), null);
  return page;
}
