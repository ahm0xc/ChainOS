import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp } from "../contract.ts";
import { callDrive, downloadDriveFile } from "../drive/api.ts";
import { exportedNameOf, exportFormats, nameOf, optionalIdOf } from "../drive/files.ts";
import { googleHttpAuth } from "../google/api.ts";
import { accountOf, googleAuthorizeUrl, googleTokenUrl, isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { googleSetup } from "../google/setup.ts";
import {
  callDocs,
  docsScope,
  docsScopeUrl,
  documentMimeType,
  documentUrlOf,
  driveScope,
  driveScopeUrl,
} from "./api.ts";
import type { DocsCall } from "./api.ts";
import {
  documentRefOf,
  imageUrlOf,
  isBlank,
  isEmpty,
  isTabId,
  nameQueryOf,
  namedStyles,
  placeholderStyles,
  pointsOf,
  replacementsOf,
  requestsOf,
  textIn,
  wholeNumberOf,
} from "./input.ts";
import {
  createdOutput,
  driveDocumentOutput,
  exportOutput,
  findOutput,
  getOutput,
  imageOutput,
  replaceOutput,
  templateOutput,
  updateOutput,
  writeOutput,
} from "./outputs.ts";
import { docsSamples } from "./samples.ts";
import {
  documentOf,
  driveDocumentOf,
  endIndexOf,
  repliesOf,
  revisionIdOf,
  stringOf,
  tabIn,
  tabsMaskOf,
  tabsOf,
  writeResultOf,
} from "./shape.ts";
import { documentFields, pollDocuments } from "./triggers.ts";

const maxSearchResults = 100;
const emptyBodyEnd = 2;
const intervals = ["1", "5", "15", "30", "60"] as const;
const exportKeys = ["pdf", "docx", "text", "markdown", "html"] as const;
const styleChoices = ["keep", ...namedStyles] as const;

const pairSchema = z.object({ key: z.json(), value: z.json() });

const documentFieldsSchema = {
  documentId: z.json().default(""),
  tab: z.json().default(""),
};

const documentField: FieldSpec = {
  kind: "text",
  name: "documentId",
  label: "Document",
  placeholder: "https://docs.google.com/document/d/…/edit",
  help: "The link or the ID of the document.",
};

const tabField: FieldSpec = {
  kind: "text",
  name: "tab",
  label: "Tab",
  placeholder: "Tab 1",
  help: "Optional. The name or the ID of a tab. Leave empty for the tab in the link, or the first tab.",
};

const folderField: FieldSpec = {
  kind: "text",
  name: "folderId",
  label: "Folder",
  placeholder: "https://drive.google.com/drive/folders/…",
  help: "Optional. The link or the ID of a Drive folder. Leave empty for My Drive.",
};

const intervalField: FieldSpec = {
  kind: "select",
  name: "interval",
  label: "Check every",
  options: intervals.map((value) => ({
    value,
    label: value === "1" ? "1 minute" : `${value} minutes`,
  })),
};

const styleLabels: Record<(typeof styleChoices)[number], string> = {
  keep: "Same as the text before it",
  NORMAL_TEXT: "Normal text",
  TITLE: "Title",
  SUBTITLE: "Subtitle",
  HEADING_1: "Heading 1",
  HEADING_2: "Heading 2",
  HEADING_3: "Heading 3",
  HEADING_4: "Heading 4",
  HEADING_5: "Heading 5",
  HEADING_6: "Heading 6",
};

const writeDocs = "{ documentId, url, revisionId } of the document that was changed.";

const driveDocumentDocs =
  "{ documentId, title, url, createdTime, modifiedTime, owners, modifiedBy }.";

type CallContext = {
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  signal?: AbortSignal;
};

function callOf(context: CallContext, scope: string): DocsCall {
  return { http: context.http, installed: context.installed, signal: context.signal, scope };
}

function documentPath(id: string, suffix = "") {
  return `/${id}${suffix}`;
}

async function loadTabs(context: CallContext, id: string, inner: string) {
  return tabsOf(
    await callDocs({
      ...callOf(context, docsScope),
      request: {
        path: documentPath(id),
        query: { includeTabsContent: "true", fields: tabsMaskOf(inner) },
      },
    }),
  );
}

async function tabIdOf(
  context: CallContext,
  ref: { id: string; tabId: string | null },
  value: JsonValue,
) {
  const wanted = textIn(value);
  if (!wanted) return ref.tabId;
  if (isTabId(wanted)) return wanted;
  return tabIn(await loadTabs(context, ref.id, "tabProperties"), wanted).tabId;
}

function inTab(tabId: string | null): JsonRecord {
  return tabId ? { tabId } : {};
}

async function sendRequests(context: CallContext, id: string, requests: JsonRecord[]) {
  return callDocs({
    ...callOf(context, docsScope),
    request: { method: "POST", path: documentPath(id, ":batchUpdate"), json: { requests } },
  });
}

async function bodyEndOf(context: CallContext, id: string, tabId: string | null) {
  const tabs = await loadTabs(
    context,
    id,
    "tabProperties,documentTab(body(content(startIndex,endIndex)))",
  );
  return endIndexOf(tabIn(tabs, tabId).content);
}

function limitOf(value: JsonValue) {
  return wholeNumberOf(value, "Max results", { fallback: 10, max: maxSearchResults });
}

function occurrencesOf(reply: JsonValue | undefined) {
  const replaced = isRecord(reply) && isRecord(reply.replaceAllText) ? reply.replaceAllText : {};
  return typeof replaced.occurrencesChanged === "number" ? replaced.occurrencesChanged : 0;
}

async function moveToFolder(context: CallContext, id: string, folder: string) {
  const call = { ...callOf(context, driveScope) };
  const current = await callDrive({
    ...call,
    request: { path: `/files/${id}`, query: { supportsAllDrives: "true", fields: "parents" } },
  });
  const parents = isRecord(current) && Array.isArray(current.parents) ? current.parents : [];
  const removable = parents.filter((parent) => typeof parent === "string" && parent !== folder);
  await callDrive({
    ...call,
    request: {
      method: "PATCH",
      path: `/files/${id}`,
      query: {
        supportsAllDrives: "true",
        fields: "id",
        addParents: folder,
        ...(removable.length > 0 ? { removeParents: removable.join(",") } : {}),
      },
      json: {},
    },
  });
}

export const docsPlugin = definePlugin({
  id: "docs",
  name: "Google Docs",
  description: "Create, read and edit Google Docs, and fill in templates.",
  icon: "GoogleDocsLogo",
  hosts: [
    "docs.googleapis.com",
    "www.googleapis.com",
    "oauth2.googleapis.com",
    "openidconnect.googleapis.com",
  ],
  installs: {
    account: {
      httpAuth: googleHttpAuth,
      label: "Google Docs account",
      description: "Create, read and edit the documents of one Google account.",
      setupGuide: "/plugins/google-docs/#set-up",
      setup: googleSetup({ name: "Google Docs API", id: "docs.googleapis.com" }),
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "1234567890-abc.apps.googleusercontent.com",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        apiName: "Google Docs API",
        managedClient: "google",
        authorizeUrl: googleAuthorizeUrl,
        tokenUrl: googleTokenUrl,
        defaultScopes: [docsScopeUrl, driveScopeUrl],
        requiredScopes: ["openid", "email"],
        authorizeParams: { access_type: "offline", prompt: "consent" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    new_document: {
      kind: "poll",
      label: "New Document",
      description: "Start the workflow when a Google Doc is created.",
      keyPrefix: "docs_new_document",
      install: "account",
      docs: {
        result: `The new document, ${driveDocumentDocs} Documents made while the workflow is off are skipped. It needs the Drive scope and the Google Drive API.`,
      },
      output: driveDocumentOutput,
      sample: docsSamples.document,
      config: z.object({
        folderId: z.json().default(""),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        {
          ...folderField,
          help: "Optional. Only documents made directly in this Drive folder start the workflow.",
        },
        intervalField,
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: async (context) =>
        pollDocuments(callOf(context, driveScope), {
          field: "createdTime",
          folder: optionalIdOf(context.config.folderId, "a folder ID"),
          documentId: null,
          state: context.state,
          limit: context.limit,
        }),
    },
    document_updated: {
      kind: "poll",
      label: "Document Updated",
      description: "Start the workflow when a Google Doc changes.",
      keyPrefix: "docs_document_updated",
      install: "account",
      docs: {
        result: `The changed document, ${driveDocumentDocs} It also starts for documents that were just created, and once per check while a document is being edited. It needs the Drive scope and the Google Drive API.`,
      },
      output: driveDocumentOutput,
      sample: docsSamples.document,
      config: z.object({
        documentId: z.json().default(""),
        folderId: z.json().default(""),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        {
          ...documentField,
          help: "Optional. The link or the ID of one document to watch. Leave empty to watch every document.",
        },
        {
          ...folderField,
          help: "Optional. Only documents directly in this Drive folder start the workflow. Not used when a document is given.",
        },
        intervalField,
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: async (context) =>
        pollDocuments(callOf(context, driveScope), {
          field: "modifiedTime",
          folder: optionalIdOf(context.config.folderId, "a folder ID"),
          documentId: isBlank(context.config.documentId)
            ? null
            : documentRefOf(context.config.documentId).id,
          state: context.state,
          limit: context.limit,
        }),
    },
  },
  actions: {
    create_document: {
      label: "Create Document",
      description: "Create a new Google Doc, with text in it if you like.",
      keyPrefix: "docs_create",
      install: "account",
      docs: {
        result:
          "{ documentId, title, url, revisionId } of the new document. A folder needs the Drive scope.",
      },
      output: createdOutput,
      sample: docsSamples.create_document,
      config: z.object({
        title: z.json().default(""),
        content: z.json().default(""),
        folderId: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "title",
          label: "Title",
          placeholder: "Meeting notes {{ trigger.body.date }}",
        },
        {
          kind: "textarea",
          name: "content",
          label: "Content",
          rows: 8,
          placeholder: "{{ nodes.summary.output.text }}",
          help: "Optional. Plain text to put in the document.",
        },
        folderField,
      ],
      validate: (config) => (isBlank(config.title) ? "Enter a title." : null),
      run: async (context) => {
        const { config } = context;
        const title = nameOf(config.title, "a title");
        const folder = optionalIdOf(config.folderId, "a folder ID");
        const created = await callDocs({
          ...callOf(context, docsScope),
          request: { method: "POST", json: { title } },
        });
        const record = isRecord(created) ? created : {};
        const documentId = stringOf(record.documentId);
        if (!documentId) throw new Error("Google Docs did not return the new document.");
        const text = textOf(config.content);
        const written = text
          ? await sendRequests(context, documentId, [
              { insertText: { text, endOfSegmentLocation: {} } },
            ])
          : null;
        if (folder) await moveToFolder(context, documentId, folder);
        return {
          output: {
            documentId,
            title: stringOf(record.title) ?? title,
            url: documentUrlOf(documentId),
            revisionId: written ? revisionIdOf(written) : stringOf(record.revisionId),
          },
        };
      },
    },
    get_document: {
      label: "Get Document",
      description: "Read a Google Doc as plain text, with its paragraphs and tables.",
      keyPrefix: "docs_get",
      install: "account",
      docs: {
        result:
          "{ documentId, title, url, revisionId, tabId, tabTitle, text, endIndex, paragraphs, tables, tabs }. Each paragraph is { text, style, startIndex, endIndex, listItem } and each table is { startIndex, endIndex, rows }, where rows is a list of lists of cell text. document holds the full API response when you ask for it.",
      },
      output: getOutput,
      sample: docsSamples.get_document,
      config: z.object({
        ...documentFieldsSchema,
        raw: z.enum(["no", "yes"]).default("no"),
      }),
      fields: [
        documentField,
        tabField,
        {
          kind: "select",
          name: "raw",
          label: "Full document JSON",
          options: [
            { value: "no", label: "Leave out" },
            { value: "yes", label: "Include" },
          ],
          help: "Include adds document, the response of the Google Docs API with every style and position. It can be large.",
        },
      ],
      validate: (config) => (isBlank(config.documentId) ? "Enter a document." : null),
      run: async (context) => {
        const { config } = context;
        const ref = documentRefOf(config.documentId);
        const document = await callDocs({
          ...callOf(context, docsScope),
          request: { path: documentPath(ref.id), query: { includeTabsContent: "true" } },
        });
        const output = documentOf(document, textIn(config.tab) || ref.tabId);
        return { output: config.raw === "yes" ? { ...output, document } : output };
      },
    },
    find_documents: {
      label: "Find Documents",
      description: "Search Google Drive for Google Docs by name.",
      keyPrefix: "docs_find",
      install: "account",
      docs: {
        result: `{ documents, count, hasMore }, where each document is ${driveDocumentDocs} It needs the Drive scope and the Google Drive API.`,
      },
      output: findOutput,
      sample: docsSamples.find_documents,
      config: z.object({
        name: z.json().default(""),
        match: z.enum(["contains", "exact"]).default("contains"),
        folderId: z.json().default(""),
        maxResults: z.json().default("10"),
      }),
      fields: [
        {
          kind: "text",
          name: "name",
          label: "Name",
          placeholder: "Offer letter",
          help: "Optional. Leave empty for the most recently changed documents.",
        },
        {
          kind: "select",
          name: "match",
          label: "Match",
          options: [
            { value: "contains", label: "Names that contain it" },
            { value: "exact", label: "The exact name" },
          ],
        },
        {
          ...folderField,
          help: "Optional. Only look at documents directly in this Drive folder.",
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "10",
          help: `From 1 to ${maxSearchResults}.`,
        },
      ],
      run: async (context) => {
        const { config } = context;
        const limit = limitOf(config.maxResults);
        const name = textIn(config.name);
        const folder = optionalIdOf(config.folderId, "a folder ID");
        const conditions = [
          `mimeType = '${documentMimeType}'`,
          "trashed = false",
          ...(name
            ? [`name ${config.match === "exact" ? "=" : "contains"} '${nameQueryOf(name)}'`]
            : []),
          ...(folder ? [`'${folder}' in parents`] : []),
        ];
        const listed = await callDrive({
          ...callOf(context, driveScope),
          request: {
            path: "/files",
            query: {
              q: conditions.join(" and "),
              orderBy: "modifiedTime desc",
              pageSize: String(limit),
              corpora: "allDrives",
              supportsAllDrives: "true",
              includeItemsFromAllDrives: "true",
              fields: `nextPageToken,files(${documentFields})`,
            },
          },
        });
        const record = isRecord(listed) ? listed : {};
        const documents = (Array.isArray(record.files) ? record.files : []).map(driveDocumentOf);
        return {
          output: {
            documents,
            count: documents.length,
            hasMore: typeof record.nextPageToken === "string",
          },
        };
      },
    },
    append_text: {
      label: "Append Text",
      description: "Add text to the end of a Google Doc.",
      keyPrefix: "docs_append",
      install: "account",
      docs: { result: writeDocs },
      output: writeOutput,
      sample: docsSamples.written,
      config: z.object({
        ...documentFieldsSchema,
        text: z.json().default(""),
        placement: z.enum(["new_line", "same_line"]).default("new_line"),
        style: z.enum(styleChoices).default("keep"),
      }),
      fields: [
        documentField,
        {
          kind: "textarea",
          name: "text",
          label: "Text",
          rows: 6,
          placeholder: "{{ trigger.body.note }}",
        },
        {
          kind: "select",
          name: "placement",
          label: "Start",
          options: [
            { value: "new_line", label: "On a new line" },
            { value: "same_line", label: "Right after the last character" },
          ],
        },
        {
          kind: "select",
          name: "style",
          label: "Style",
          options: styleChoices.map((value) => ({ value, label: styleLabels[value] })),
          help: "The paragraph style of the added text.",
        },
        tabField,
      ],
      validate: (config) => {
        if (isBlank(config.documentId)) return "Enter a document.";
        return isEmpty(config.text) ? "Enter the text to add." : null;
      },
      run: async (context) => {
        const { config } = context;
        const ref = documentRefOf(config.documentId);
        const text = textOf(config.text);
        if (!text) throw new Error("Enter the text to add.");
        const tabId = await tabIdOf(context, ref, config.tab);
        const styled = config.style !== "keep";
        const end =
          styled || config.placement === "new_line"
            ? await bodyEndOf(context, ref.id, tabId)
            : emptyBodyEnd;
        const lead = config.placement === "new_line" && end > emptyBodyEnd ? "\n" : "";
        const start = end - 1 + lead.length;
        const reply = await sendRequests(context, ref.id, [
          { insertText: { text: `${lead}${text}`, endOfSegmentLocation: inTab(tabId) } },
          ...(styled
            ? [
                {
                  updateParagraphStyle: {
                    range: { startIndex: start, endIndex: start + text.length, ...inTab(tabId) },
                    paragraphStyle: { namedStyleType: config.style },
                    fields: "namedStyleType",
                  },
                },
              ]
            : []),
        ]);
        return { output: writeResultOf(ref.id, reply) };
      },
    },
    insert_text: {
      label: "Insert Text",
      description: "Put text at a position inside a Google Doc.",
      keyPrefix: "docs_insert",
      install: "account",
      docs: {
        result: `${writeDocs} Index 1 is the start of the document. Get Document returns the startIndex and endIndex of every paragraph.`,
      },
      output: writeOutput,
      sample: docsSamples.written,
      config: z.object({
        ...documentFieldsSchema,
        text: z.json().default(""),
        index: z.json().default("1"),
      }),
      fields: [
        documentField,
        {
          kind: "textarea",
          name: "text",
          label: "Text",
          rows: 6,
          placeholder: "{{ trigger.body.note }}",
        },
        {
          kind: "text",
          name: "index",
          label: "Index",
          placeholder: "1",
          help: "Where the text goes. 1 is the start of the document, and the index has to be below the endIndex that Get Document returns.",
        },
        tabField,
      ],
      validate: (config) => {
        if (isBlank(config.documentId)) return "Enter a document.";
        return isEmpty(config.text) ? "Enter the text to insert." : null;
      },
      run: async (context) => {
        const { config } = context;
        const ref = documentRefOf(config.documentId);
        const text = textOf(config.text);
        if (!text) throw new Error("Enter the text to insert.");
        const index = wholeNumberOf(config.index, "Index", { fallback: 1 });
        const tabId = await tabIdOf(context, ref, config.tab);
        const reply = await sendRequests(context, ref.id, [
          { insertText: { text, location: { index, ...inTab(tabId) } } },
        ]);
        return { output: writeResultOf(ref.id, reply) };
      },
    },
    replace_text: {
      label: "Find and Replace",
      description: "Replace every occurrence of a piece of text in a Google Doc.",
      keyPrefix: "docs_replace",
      install: "account",
      docs: {
        result:
          "{ documentId, url, revisionId, occurrencesChanged }. occurrencesChanged is 0 when the text was not found.",
      },
      output: replaceOutput,
      sample: docsSamples.replace_text,
      config: z.object({
        ...documentFieldsSchema,
        find: z.json().default(""),
        replace: z.json().default(""),
        matchCase: z.enum(["no", "yes"]).default("no"),
        findAs: z.enum(["text", "regex"]).default("text"),
      }),
      fields: [
        documentField,
        { kind: "text", name: "find", label: "Find", placeholder: "Acme Inc." },
        {
          kind: "textarea",
          name: "replace",
          label: "Replace with",
          rows: 3,
          placeholder: "{{ trigger.body.company }}",
          help: "Leave empty to remove the text.",
        },
        {
          kind: "select",
          name: "matchCase",
          label: "Match case",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes" },
          ],
        },
        {
          kind: "select",
          name: "findAs",
          label: "Find as",
          options: [
            { value: "text", label: "Plain text" },
            { value: "regex", label: "Regular expression" },
          ],
        },
        {
          ...tabField,
          help: "Optional. The name or the ID of a tab. Leave empty to replace in every tab.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.documentId)) return "Enter a document.";
        return isEmpty(config.find) ? "Enter the text to find." : null;
      },
      run: async (context) => {
        const { config } = context;
        const ref = documentRefOf(config.documentId);
        const find = textOf(config.find);
        if (!find) throw new Error("Enter the text to find.");
        const tabId = await tabIdOf(context, { id: ref.id, tabId: null }, config.tab);
        const reply = await sendRequests(context, ref.id, [
          {
            replaceAllText: {
              containsText: {
                text: find,
                matchCase: config.matchCase === "yes",
                ...(config.findAs === "regex" ? { searchByRegex: true } : {}),
              },
              replaceText: textOf(config.replace),
              ...(tabId ? { tabsCriteria: { tabIds: [tabId] } } : {}),
            },
          },
        ]);
        return {
          output: {
            ...writeResultOf(ref.id, reply),
            occurrencesChanged: occurrencesOf(repliesOf(reply)[0]),
          },
        };
      },
    },
    insert_image: {
      label: "Insert Image",
      description: "Add an image from a public link to a Google Doc.",
      keyPrefix: "docs_image",
      install: "account",
      docs: {
        result:
          "{ documentId, url, revisionId, objectId }. Google fetches the image itself, so the link has to be public, and the image a PNG, JPEG or GIF under 50 MB.",
      },
      output: imageOutput,
      sample: docsSamples.insert_image,
      config: z.object({
        ...documentFieldsSchema,
        imageUrl: z.json().default(""),
        position: z.enum(["end", "index"]).default("end"),
        index: z.json().default(""),
        width: z.json().default(""),
        height: z.json().default(""),
      }),
      fields: [
        documentField,
        {
          kind: "text",
          name: "imageUrl",
          label: "Image link",
          placeholder: "https://example.com/chart.png",
          help: "A public link to a PNG, JPEG or GIF.",
        },
        {
          kind: "select",
          name: "position",
          label: "Position",
          options: [
            { value: "end", label: "At the end" },
            { value: "index", label: "At an index" },
          ],
        },
        {
          kind: "text",
          name: "index",
          label: "Index",
          placeholder: "1",
          showWhen: { field: "position", equals: ["index"] },
        },
        {
          kind: "text",
          name: "width",
          label: "Width",
          placeholder: "300",
          help: "Optional, in points. 72 points are one inch. With only one of width and height, the image keeps its proportions.",
        },
        { kind: "text", name: "height", label: "Height", placeholder: "200" },
        tabField,
      ],
      validate: (config) => {
        if (isBlank(config.documentId)) return "Enter a document.";
        return isBlank(config.imageUrl) ? "Enter the link of the image." : null;
      },
      run: async (context) => {
        const { config } = context;
        const ref = documentRefOf(config.documentId);
        const uri = imageUrlOf(config.imageUrl);
        const width = pointsOf(config.width, "Width");
        const height = pointsOf(config.height, "Height");
        const index = config.position === "index" ? wholeNumberOf(config.index, "Index", {}) : null;
        const tabId = await tabIdOf(context, ref, config.tab);
        const objectSize: JsonRecord = {
          ...(width === null ? {} : { width: { magnitude: width, unit: "PT" } }),
          ...(height === null ? {} : { height: { magnitude: height, unit: "PT" } }),
        };
        const reply = await sendRequests(context, ref.id, [
          {
            insertInlineImage: {
              uri,
              ...(index === null
                ? { endOfSegmentLocation: inTab(tabId) }
                : { location: { index, ...inTab(tabId) } }),
              ...(width === null && height === null ? {} : { objectSize }),
            },
          },
        ]);
        const first = repliesOf(reply)[0];
        const inserted =
          isRecord(first) && isRecord(first.insertInlineImage) ? first.insertInlineImage : {};
        return {
          output: { ...writeResultOf(ref.id, reply), objectId: stringOf(inserted.objectId) },
        };
      },
    },
    create_from_template: {
      label: "Create Document from Template",
      description: "Copy a template document and fill in its placeholders.",
      keyPrefix: "docs_template",
      install: "account",
      docs: {
        result:
          "{ documentId, title, url, revisionId, occurrencesChanged, missing }. missing lists the placeholders that were not found in the template. The template itself is not changed. It needs the Drive scope and the Google Drive API.",
      },
      output: templateOutput,
      sample: docsSamples.create_from_template,
      config: z.object({
        templateId: z.json().default(""),
        title: z.json().default(""),
        folderId: z.json().default(""),
        placeholderStyle: z.enum(placeholderStyles).default("curly"),
        mapping: z.enum(["pairs", "json"]).default("pairs"),
        placeholders: z.array(pairSchema).default([]),
        data: z.json().default(""),
        matchCase: z.enum(["yes", "no"]).default("yes"),
      }),
      fields: [
        {
          ...documentField,
          name: "templateId",
          label: "Template",
          help: "The link or the ID of the document to copy.",
        },
        {
          kind: "text",
          name: "title",
          label: "Title",
          placeholder: "Offer letter for {{ trigger.body.name }}",
          help: "The name of the new document.",
        },
        {
          kind: "select",
          name: "placeholderStyle",
          label: "Placeholders look like",
          options: [
            { value: "curly", label: "{{name}}" },
            { value: "single", label: "{name}" },
            { value: "square", label: "[name]" },
            { value: "angle", label: "<<name>>" },
            { value: "exact", label: "The name as written, with nothing around it" },
          ],
          help: "How placeholders are written in the template. Give only the name below, without the brackets.",
        },
        {
          kind: "select",
          name: "mapping",
          label: "Values",
          options: [
            { value: "pairs", label: "Set each placeholder" },
            { value: "json", label: "From JSON" },
          ],
          help: "From JSON takes an object whose keys are placeholder names.",
        },
        {
          kind: "pairs",
          name: "placeholders",
          label: "Placeholders",
          keyPlaceholder: "name",
          valuePlaceholder: "{{ trigger.body.name }}",
          help: "The name of the placeholder, and the text to put in its place.",
          showWhen: { field: "mapping", equals: ["pairs"] },
        },
        {
          kind: "code",
          language: "json",
          name: "data",
          label: "Placeholder data",
          placeholder: '{{ trigger.body }}  or  { "name": "Ada", "start_date": "2026-02-01" }',
          showWhen: { field: "mapping", equals: ["json"] },
        },
        {
          kind: "select",
          name: "matchCase",
          label: "Match case",
          options: [
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ],
        },
        folderField,
      ],
      validate: (config) => {
        if (isBlank(config.templateId)) return "Enter a template.";
        return isBlank(config.title) ? "Enter a title." : null;
      },
      run: async (context) => {
        const { config } = context;
        const template = documentRefOf(config.templateId, "a template");
        const title = nameOf(config.title, "a title");
        const folder = optionalIdOf(config.folderId, "a folder ID");
        const replacements = replacementsOf(config, config.placeholderStyle);
        const copied = await callDrive({
          ...callOf(context, driveScope),
          request: {
            method: "POST",
            path: `/files/${template.id}/copy`,
            query: { supportsAllDrives: "true", fields: "id,name,mimeType" },
            json: { name: title, ...(folder ? { parents: [folder] } : {}) },
          },
        });
        const record = isRecord(copied) ? copied : {};
        const documentId = stringOf(record.id);
        if (!documentId) throw new Error("Google Drive did not return the copy of the template.");
        const reply =
          replacements.length > 0
            ? await sendRequests(
                context,
                documentId,
                replacements.map(({ find, replace }) => ({
                  replaceAllText: {
                    containsText: { text: find, matchCase: config.matchCase === "yes" },
                    replaceText: replace,
                  },
                })),
              )
            : null;
        const counts = replacements.map((_, position) => occurrencesOf(repliesOf(reply)[position]));
        return {
          output: {
            documentId,
            title: stringOf(record.name) ?? title,
            url: documentUrlOf(documentId),
            revisionId: reply ? revisionIdOf(reply) : null,
            occurrencesChanged: counts.reduce((total, count) => total + count, 0),
            missing: replacements
              .filter((_, position) => counts[position] === 0)
              .map(({ name }) => name),
          },
        };
      },
    },
    export_document: {
      label: "Export Document",
      description: "Download a Google Doc as a PDF, Word, text, Markdown or HTML file.",
      keyPrefix: "docs_export",
      install: "account",
      docs: {
        result:
          "{ documentId, name, mimeType, size, file }. file can be passed to nodes that take a file, such as an email attachment. Google exports at most 10 MB. It needs the Drive scope and the Google Drive API.",
      },
      output: exportOutput,
      sample: docsSamples.export_document,
      config: z.object({
        documentId: z.json().default(""),
        format: z.enum(exportKeys).default("pdf"),
        fileName: z.json().default(""),
      }),
      fields: [
        documentField,
        {
          kind: "select",
          name: "format",
          label: "Format",
          options: [
            { value: "pdf", label: "PDF" },
            { value: "docx", label: "Word (.docx)" },
            { value: "text", label: "Plain text" },
            { value: "markdown", label: "Markdown" },
            { value: "html", label: "HTML" },
          ],
        },
        {
          kind: "text",
          name: "fileName",
          label: "File name",
          placeholder: "Offer letter",
          help: "Optional. Leave empty to use the title of the document.",
        },
      ],
      validate: (config) => (isBlank(config.documentId) ? "Enter a document." : null),
      run: async (context) => {
        const { config } = context;
        const ref = documentRefOf(config.documentId);
        const format = exportFormats[config.format]!;
        const call = callOf(context, driveScope);
        const named = isBlank(config.fileName)
          ? await callDrive({
              ...call,
              request: {
                path: `/files/${ref.id}`,
                query: { supportsAllDrives: "true", fields: "name" },
              },
            })
          : null;
        const base = isRecord(named)
          ? (stringOf(named.name) ?? ref.id)
          : nameOf(config.fileName, "a file name");
        const name = exportedNameOf(base, format);
        const file = await downloadDriveFile(
          {
            ...call,
            request: { path: `/files/${ref.id}/export`, query: { mimeType: format.mimeType } },
          },
          { name, mimeType: format.mimeType },
        );
        return {
          output: { documentId: ref.id, name, mimeType: format.mimeType, size: file.size, file },
        };
      },
    },
    update_document: {
      label: "Update Document",
      description: "Send your own list of Google Docs API requests to a document.",
      keyPrefix: "docs_update",
      install: "account",
      docs: {
        result:
          "{ documentId, url, revisionId, replies }. Requests is the requests list of a documents.batchUpdate call, for anything the other nodes do not cover, such as tables, page breaks, bullets and text styles. The requests are applied together, or not at all.",
      },
      output: updateOutput,
      sample: docsSamples.update_document,
      config: z.object({
        documentId: z.json().default(""),
        requests: z.json().default(""),
      }),
      fields: [
        documentField,
        {
          kind: "code",
          language: "json",
          name: "requests",
          label: "Requests",
          placeholder: '[{ "insertPageBreak": { "endOfSegmentLocation": {} } }]',
          help: "A JSON list of requests, as the Google Docs API documents them for documents.batchUpdate.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.documentId)) return "Enter a document.";
        return isBlank(config.requests) ? "Enter the requests." : null;
      },
      run: async (context) => {
        const { config } = context;
        const ref = documentRefOf(config.documentId);
        const reply = await sendRequests(context, ref.id, requestsOf(config.requests));
        return {
          output: {
            ...writeResultOf(ref.id, reply),
            replies: repliesOf(reply).map((item) => (isRecord(item) ? item : {})),
          },
        };
      },
    },
  },
});
