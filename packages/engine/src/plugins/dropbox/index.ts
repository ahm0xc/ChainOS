import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { sleep } from "../../sleep.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, NodeResult } from "../contract.ts";
import { assertDownloadSize, contentOf, isBlank, nameOf, stringOf } from "../drive/files.ts";
import { textOfBytes } from "../files.ts";
import { isRecord } from "../google/api.ts";
import { accessTokenOf } from "./api.ts";
import {
  accountOf,
  callDropbox,
  downloadDropbox,
  downloadDropboxFile,
  dropboxAuthorizeUrl,
  dropboxTokenUrl,
  errorSummaryOf,
  failureOf,
  requestDropbox,
} from "./api.ts";
import type { DropboxCall } from "./api.ts";
import { includeOptions, listChanges } from "./changes.ts";
import {
  baseNameOf,
  entriesOf,
  folderPathOf,
  isBinaryMimeType,
  inferredNameOf,
  joinPath,
  limitOf,
  linkOf,
  metadataOf,
  mimeTypeOfName,
  parentPathOf,
  pathOf,
  summaryOf,
} from "./files.ts";
import {
  accountOutput,
  changeEventOutput,
  changesOutput,
  downloadOutput,
  fileOutput,
  filesOutput,
  savedUrlOutput,
  shareOutput,
  temporaryLinkOutput,
} from "./outputs.ts";
import { dropboxSamples } from "./samples.ts";
import { dropboxSetup } from "./setup.ts";
import { uploadInChunks } from "./upload.ts";
import { parseChange } from "./webhook.ts";

const accountScope = "account_info.read";
const metadataScope = "files.metadata.read";
const readScope = "files.content.read";
const writeScope = "files.content.write";
const sharingReadScope = "sharing.read";
const sharingWriteScope = "sharing.write";

const maxSearchResults = 100;
const maxListResults = 1000;
const maxSaveWaitSeconds = 300;
const savePollMs = 2000;

const conflicts = ["rename", "overwrite", "fail"] as const;
const moveConflicts = ["rename", "fail"] as const;
const shareActions = ["create", "list", "remove"] as const;
const exportFormats = ["default", "markdown", "html", "plain_text"] as const;

const exportExtensions: Record<string, string> = {
  markdown: "md",
  html: "html",
  plain_text: "txt",
};

const pathField: FieldSpec = {
  kind: "text",
  name: "path",
  label: "File path",
  placeholder: "/Reports/2026/summary.pdf",
  help: "The path or the id of the file or folder, as returned by List Folder, Search Files or List Changes.",
};

const folderField: FieldSpec = {
  kind: "text",
  name: "folder",
  label: "Folder",
  placeholder: "/Reports",
  help: "Optional. The path of a folder. Leave empty for the top of the Dropbox.",
};

const destinationFields: FieldSpec[] = [
  {
    kind: "text",
    name: "folder",
    label: "Destination folder",
    placeholder: "/Archive",
    help: "Optional. Leave empty to stay in the same folder. Use / for the top of the Dropbox.",
  },
  {
    kind: "text",
    name: "name",
    label: "New name",
    placeholder: "summary-final.pdf",
    help: "Optional. Leave empty to keep the name.",
  },
  {
    kind: "select",
    name: "conflict",
    label: "If the name is taken",
    options: [
      { value: "rename", label: "Keep both, and add a number to the name" },
      { value: "fail", label: "Stop with an error" },
    ],
  },
];

const dropboxFileDocs =
  "{ id, name, type, isFolder, path, pathLower, parentPath, size, rev, contentHash, clientModified, serverModified, isDownloadable } of the file or folder. type is file, folder or deleted.";

function requirePath(config: Record<string, JsonValue>) {
  return isBlank(config.path) ? "Enter a file path." : null;
}

function modeOf(conflict: (typeof conflicts)[number]) {
  return {
    mode: conflict === "overwrite" ? "overwrite" : "add",
    autorename: conflict === "rename",
  };
}

function expiresOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) return null;
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${text} is not a date. Use one such as 2026-12-31 or 2026-12-31T18:00:00Z.`);
  }
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function decodedNameOf(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function isAsAsked(
  link: ReturnType<typeof linkOf>,
  audience: "public" | "team",
  expires: string | null,
) {
  if (link.visibility !== (audience === "team" ? "team_only" : "public")) return false;
  if (!expires) return true;
  return typeof link.expires === "string" && Date.parse(link.expires) === Date.parse(expires);
}

function urlOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) throw new Error("Enter a URL.");
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
    throw new Error(`${text} is not a valid URL. Include https:// at the start.`);
  }
  return url;
}

function waitSecondsOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) return 60;
  const seconds = Number(text);
  if (!Number.isInteger(seconds) || seconds < 0 || seconds > maxSaveWaitSeconds) {
    throw new Error(`Wait must be a whole number of seconds from 0 to ${maxSaveWaitSeconds}.`);
  }
  return seconds;
}

function extensionsOf(value: JsonValue) {
  return textOf(value)
    .split(/[\s,]+/)
    .map((item) => item.trim().replace(/^\./, "").toLowerCase())
    .filter(Boolean);
}

async function destinationOf(
  call: DropboxCall,
  source: string,
  config: { folder: JsonValue; name: JsonValue },
) {
  const hasFolder = !isBlank(config.folder);
  const hasName = !isBlank(config.name);
  if (hasFolder && hasName) {
    return joinPath(
      folderPathOf(config.folder, "the destination folder"),
      nameOf(config.name, "the new name"),
    );
  }
  const current = summaryOf(
    await callDropbox(
      { ...call, scope: metadataScope },
      { path: "/files/get_metadata", args: { path: source } },
    ),
  );
  const currentPath = stringOf(current.path);
  if (!currentPath) throw new Error("Dropbox did not say where that file is.");
  return joinPath(
    hasFolder ? folderPathOf(config.folder, "the destination folder") : parentPathOf(currentPath),
    hasName ? nameOf(config.name, "the new name") : baseNameOf(currentPath),
  );
}

async function listFiles(call: DropboxCall, args: JsonValue, limit: number) {
  let body = await callDropbox(call, { path: "/files/list_folder", args });
  const entries = [...entriesOf(body)];
  while (isRecord(body) && body.has_more === true && entries.length < limit) {
    body = await callDropbox(call, {
      path: "/files/list_folder/continue",
      args: { cursor: body.cursor ?? "" },
    });
    entries.push(...entriesOf(body));
  }
  const hasMore = entries.length > limit || (isRecord(body) && body.has_more === true);
  const files = entries.slice(0, limit).map(summaryOf);
  return { files, count: files.length, hasMore };
}

export const dropboxPlugin = definePlugin({
  id: "dropbox",
  name: "Dropbox",
  description: "Watch, read, upload, organize and share files in Dropbox.",
  icon: "Cube",
  hosts: ["api.dropboxapi.com", "content.dropboxapi.com"],
  installs: {
    account: {
      httpAuth: async ({ values, http }) => ({
        headers: { Authorization: `Bearer ${await accessTokenOf(http, values)}` },
      }),
      label: "Dropbox account",
      description: "Watch, read, upload and share files in one Dropbox.",
      setupGuide: "/plugins/dropbox/#set-up",
      setup: dropboxSetup,
      fields: [
        { kind: "text", name: "clientId", label: "App key", placeholder: "a1b2c3d4e5f6g7h" },
        { kind: "secret", name: "clientSecret", label: "App secret" },
      ],
      oauth: {
        provider: "Dropbox",
        apiName: "Dropbox API",
        missingRefreshTokenHelp:
          "Dropbox did not return a refresh token. Start again from Plugins and connect once more.",
        authorizeUrl: dropboxAuthorizeUrl,
        tokenUrl: dropboxTokenUrl,
        defaultScopes: [metadataScope, readScope, writeScope, sharingReadScope, sharingWriteScope],
        requiredScopes: [accountScope],
        authorizeParams: { token_access_type: "offline" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    files_changed: {
      kind: "webhook",
      label: "Files Changed",
      description:
        "Start the workflow when something is added, changed or deleted in the Dropbox account.",
      keyPrefix: "dropbox_change",
      install: "account",
      docs: {
        result:
          "{ accounts, count, payload }. Dropbox only says that an account changed, not which files, so add a List Changes node after this trigger to get them. accounts are the ids of the Dropbox accounts that changed. Runs only while the workflow is published and on. Add the webhook URL of this trigger under Webhooks on the Settings tab of your Dropbox app, after the workflow is on, because Dropbox checks the address as soon as you add it. Dropbox can notify more than once for one change, and List Changes returns each change only once.",
      },
      output: changeEventOutput,
      sample: dropboxSamples.files_changed,
      config: z.object({}),
      fields: [],
      method: () => "ANY",
      parse: ({ request, installed }) => parseChange(request, installed),
    },
  },
  actions: {
    list_changes: {
      label: "List Changes",
      description: "Get the files that were added, changed or deleted since this node last ran.",
      keyPrefix: "dropbox_changes",
      install: "account",
      docs: {
        result: `{ changes, count, hasMore, started }. Each change is ${dropboxFileDocs} The node remembers its position, so every change comes back once. The first run starts watching and returns no changes, unless it is set to return what is already there. Use it after a Files Changed trigger, or after a Schedule Trigger to check on a timer. Running the node in the editor also moves its position forward. Changing the folder starts it again.`,
      },
      output: changesOutput,
      sample: dropboxSamples.list_changes,
      config: z.object({
        folder: z.json().default(""),
        recursive: z.enum(["yes", "no"]).default("yes"),
        include: z.enum(includeOptions).default("files"),
        startFrom: z.enum(["now", "existing"]).default("now"),
        maxResults: z.json().default("100"),
      }),
      fields: [
        { ...folderField, help: "Optional. Leave empty to watch the whole Dropbox." },
        {
          kind: "select",
          name: "recursive",
          label: "Subfolders",
          options: [
            { value: "yes", label: "Include" },
            { value: "no", label: "Leave out" },
          ],
        },
        {
          kind: "select",
          name: "include",
          label: "Return",
          options: [
            { value: "files", label: "New and changed files" },
            { value: "files_folders", label: "New and changed files and folders" },
            { value: "all", label: "Everything, with deletions" },
          ],
          help: "A deletion comes back with type set to deleted.",
        },
        {
          kind: "select",
          name: "startFrom",
          label: "On the first run",
          options: [
            { value: "now", label: "Start watching, and return nothing" },
            { value: "existing", label: "Return what is already in the folder" },
          ],
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max changes",
          placeholder: "100",
          help: `From 1 to ${maxListResults}. The rest waits for the next run, and hasMore says so.`,
        },
      ],
      run: async ({ config, installed, http, signal, storage, node, workflowId }) => ({
        output: await listChanges({
          call: { http, installed, signal, scope: metadataScope },
          storage,
          key: workflowId ? `changes:${workflowId}:${node.id}` : `changes:${node.id}`,
          legacyKey: workflowId ? `changes:${node.id}` : undefined,
          path: folderPathOf(config.folder, "a folder"),
          recursive: config.recursive === "yes",
          include: config.include,
          startFrom: config.startFrom,
          limit: limitOf(config.maxResults, 100, maxListResults, "Max changes"),
        }),
      }),
    },
    list_folder: {
      label: "List Folder",
      description: "List the files and folders inside a folder.",
      keyPrefix: "dropbox_list",
      install: "account",
      docs: { result: `{ files, count, hasMore }. Each one is ${dropboxFileDocs}` },
      output: filesOutput,
      sample: dropboxSamples.list_folder,
      config: z.object({
        folder: z.json().default(""),
        recursive: z.enum(["no", "yes"]).default("no"),
        maxResults: z.json().default("100"),
      }),
      fields: [
        folderField,
        {
          kind: "select",
          name: "recursive",
          label: "Subfolders",
          options: [
            { value: "no", label: "Leave out" },
            { value: "yes", label: "Include everything inside them" },
          ],
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "100",
          help: `From 1 to ${maxListResults}.`,
        },
      ],
      run: async ({ config, installed, http, signal }) => {
        const limit = limitOf(config.maxResults, 100, maxListResults, "Max results");
        return {
          output: await listFiles(
            { http, installed, signal, scope: metadataScope },
            {
              path: folderPathOf(config.folder, "a folder"),
              recursive: config.recursive === "yes",
              limit,
              include_non_downloadable_files: true,
            },
            limit,
          ),
        };
      },
    },
    search_files: {
      label: "Search Files",
      description: "Find files and folders by name or by what is inside them.",
      keyPrefix: "dropbox_search",
      install: "account",
      docs: {
        result: `{ files, count, hasMore }. Each one is ${dropboxFileDocs} Searching inside files needs a paid Dropbox plan.`,
      },
      output: filesOutput,
      sample: dropboxSamples.search_files,
      config: z.object({
        query: z.json().default(""),
        folder: z.json().default(""),
        searchIn: z.enum(["all", "names"]).default("all"),
        extensions: z.json().default(""),
        maxResults: z.json().default("10"),
      }),
      fields: [
        { kind: "text", name: "query", label: "Search", placeholder: "invoice 2026" },
        { ...folderField, help: "Optional. Search only inside this folder." },
        {
          kind: "select",
          name: "searchIn",
          label: "Look in",
          options: [
            { value: "all", label: "Names and content" },
            { value: "names", label: "Names only" },
          ],
        },
        {
          kind: "text",
          name: "extensions",
          label: "File types",
          placeholder: "pdf, docx",
          help: "Optional. Only files with these extensions.",
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "10",
          help: `From 1 to ${maxSearchResults}.`,
        },
      ],
      validate: (config) => (isBlank(config.query) ? "Enter what to search for." : null),
      run: async ({ config, installed, http, signal }) => {
        const query = textOf(config.query).trim();
        if (!query) throw new Error("Enter what to search for.");
        const folder = folderPathOf(config.folder, "a folder");
        const extensions = extensionsOf(config.extensions);
        const found = await callDropbox(
          { http, installed, signal, scope: metadataScope },
          {
            path: "/files/search_v2",
            args: {
              query,
              options: {
                max_results: limitOf(config.maxResults, 10, maxSearchResults, "Max results"),
                file_status: "active",
                filename_only: config.searchIn === "names",
                ...(folder ? { path: folder } : {}),
                ...(extensions.length > 0 ? { file_extensions: extensions } : {}),
              },
            },
          },
        );
        const record = isRecord(found) ? found : {};
        const files = (Array.isArray(record.matches) ? record.matches : []).map((match) =>
          metadataOf(isRecord(match) ? (match.metadata ?? null) : null),
        );
        return { output: { files, count: files.length, hasMore: record.has_more === true } };
      },
    },
    get_file: {
      label: "Get File",
      description: "Read the details of one file or folder.",
      keyPrefix: "dropbox_get",
      install: "account",
      docs: { result: dropboxFileDocs },
      output: fileOutput,
      sample: dropboxSamples.get_file,
      config: z.object({ path: z.json().default("") }),
      fields: [pathField],
      validate: requirePath,
      run: async ({ config, installed, http, signal }) => ({
        output: summaryOf(
          await callDropbox(
            { http, installed, signal, scope: metadataScope },
            { path: "/files/get_metadata", args: { path: pathOf(config.path, "a file path") } },
          ),
        ),
      }),
    },
    download_file: {
      label: "Download File",
      description: "Get the content of a file, or export a Dropbox Paper doc.",
      keyPrefix: "dropbox_download",
      install: "account",
      docs: {
        result:
          "{ id, name, path, mimeType, size, file } where file is a file that other nodes accept. With text output, { id, name, path, mimeType, size, text } instead, for text up to 5 MB. mimeType is worked out from the file name.",
      },
      output: downloadOutput,
      sample: dropboxSamples.download_file,
      config: z.object({
        path: z.json().default(""),
        returnAs: z.enum(["file", "text"]).default("file"),
        exportAs: z.enum(exportFormats).default("default"),
      }),
      fields: [
        pathField,
        {
          kind: "select",
          name: "returnAs",
          label: "Return",
          options: [
            { value: "file", label: "A file" },
            { value: "text", label: "Text" },
          ],
          help: "A file works for any type and can be passed to Upload File or other nodes. Text only works for text-based files.",
        },
        {
          kind: "select",
          name: "exportAs",
          label: "Export Paper docs as",
          options: [
            { value: "default", label: "Automatic" },
            { value: "markdown", label: "Markdown" },
            { value: "html", label: "HTML" },
            { value: "plain_text", label: "Plain text" },
          ],
          help: "Only used for files Dropbox cannot download as they are, such as Paper docs.",
        },
      ],
      validate: requirePath,
      run: async ({ config, installed, http, signal, limits, files }) => {
        const call = { http, installed, signal, scope: readScope };
        const path = pathOf(config.path, "a file path");
        const info = summaryOf(
          await callDropbox(
            { ...call, scope: metadataScope },
            { path: "/files/get_metadata", args: { path } },
          ),
        );
        if (info.type === "folder") {
          throw new Error("That is a folder. Use List Folder to see what is inside.");
        }
        const name = stringOf(info.name) ?? "file";
        const described = { id: info.id ?? null, path: info.path ?? null };
        if (!info.isDownloadable) {
          const exported = await downloadDropbox(call, {
            path: "/files/export",
            args: {
              path,
              ...(config.exportAs === "default" ? {} : { export_format: config.exportAs }),
            },
          });
          const metadata = isRecord(exported.result.export_metadata)
            ? exported.result.export_metadata
            : {};
          const extension = exportExtensions[config.exportAs];
          const exportedName =
            stringOf(metadata.name) ??
            (extension ? `${name.replace(/\.[^.]+$/, "")}.${extension}` : name);
          const mimeType = mimeTypeOfName(exportedName);
          const base = {
            ...described,
            name: exportedName,
            mimeType,
            size: exported.bytes.byteLength,
          };
          if (config.returnAs === "text") {
            return { output: { ...base, text: textOfBytes(exported.bytes) } };
          }
          const file = await files.create({ name: exportedName, mimeType, bytes: exported.bytes });
          return { output: { ...base, file } };
        }
        const mimeType = mimeTypeOfName(name);
        const size = typeof info.size === "number" ? info.size : null;
        const request = { path: "/files/download", args: { path } };
        if (config.returnAs === "text") {
          if (isBinaryMimeType(mimeType)) {
            throw new Error(`${name} is not a text file. Return it as a file instead.`);
          }
          assertDownloadSize(size, limits.maxHttpResponseBytes);
          const downloaded = await downloadDropbox(call, request);
          return {
            output: {
              ...described,
              name,
              mimeType,
              size: downloaded.bytes.byteLength,
              text: textOfBytes(downloaded.bytes),
            },
          };
        }
        assertDownloadSize(size, limits.maxFileBytes);
        const { file } = await downloadDropboxFile(call, request, { name, mimeType });
        return { output: { ...described, name, mimeType, size: file.size, file } };
      },
    },
    upload_file: {
      label: "Upload File",
      description: "Upload text or another node’s file to a folder.",
      keyPrefix: "dropbox_upload",
      install: "account",
      docs: {
        result: `${dropboxFileDocs} Text content up to 5 MB, or a file from another node. A large file is sent in parts.`,
      },
      output: fileOutput,
      sample: dropboxSamples.upload_file,
      config: z.object({
        folder: z.json().default(""),
        name: z.json().default(""),
        content: z.json().default(""),
        conflict: z.enum(conflicts).default("rename"),
      }),
      fields: [
        folderField,
        {
          kind: "text",
          name: "name",
          label: "File name",
          placeholder: "report-{{ trigger.body.month }}.csv",
          help: "Optional when the content is a file that already has a name.",
        },
        {
          kind: "textarea",
          name: "content",
          label: "Content",
          rows: 8,
          placeholder: "{{ nodes.download.output.file }}",
          help: "Text, or a file from another node.",
        },
        {
          kind: "select",
          name: "conflict",
          label: "If the file exists",
          options: [
            { value: "rename", label: "Keep both, and add a number to the name" },
            { value: "overwrite", label: "Replace it" },
            { value: "fail", label: "Stop with an error" },
          ],
        },
      ],
      validate: (config) =>
        isBlank(config.name) && isBlank(config.content)
          ? "Enter a file name or some content."
          : null,
      run: async ({ config, installed, http, signal, limits, files }) => {
        const content = await contentOf(config.content, limits, files);
        const name = isBlank(config.name)
          ? inferredNameOf(content.name ?? "")
          : nameOf(config.name, "a file name");
        if (!name) throw new Error("Enter a file name.");
        const commit = {
          path: joinPath(folderPathOf(config.folder, "a folder"), name),
          ...modeOf(config.conflict),
        };
        const call = { http, installed, signal, scope: writeScope };
        const uploaded = content.file
          ? await uploadInChunks({ call, files, commit, file: content.file })
          : await callDropbox(call, {
              path: "/files/upload",
              args: commit,
              bodyBytes: content.bytes,
            });
        return { output: summaryOf(uploaded) };
      },
    },
    create_folder: {
      label: "Create Folder",
      description: "Create a folder, or get it when it is already there.",
      keyPrefix: "dropbox_folder",
      install: "account",
      docs: {
        result: `${dropboxFileDocs} Folders above it that are missing are created too. A folder that already exists is returned as it is, so the node is safe to run again.`,
      },
      output: fileOutput,
      sample: dropboxSamples.create_folder,
      config: z.object({ path: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "path",
          label: "Folder path",
          placeholder: "/Invoices/{{ trigger.body.year }}",
        },
      ],
      validate: (config) => (isBlank(config.path) ? "Enter a folder path." : null),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal, scope: writeScope };
        const path = pathOf(config.path, "a folder path");
        const response = await requestDropbox(call, {
          path: "/files/create_folder_v2",
          args: { path, autorename: false },
        });
        if (response.status < 400) return { output: metadataOf(response.body) };
        if (
          response.status !== 409 ||
          !errorSummaryOf(response).startsWith("path/conflict/folder")
        ) {
          throw new Error(failureOf(response, call.scope));
        }
        const existing = await callDropbox(
          { ...call, scope: metadataScope },
          { path: "/files/get_metadata", args: { path } },
        );
        return { output: summaryOf(existing) };
      },
    },
    copy_file: {
      label: "Copy File",
      description: "Make a copy of a file or folder.",
      keyPrefix: "dropbox_copy",
      install: "account",
      docs: { result: `${dropboxFileDocs} This is the copy.` },
      output: fileOutput,
      sample: dropboxSamples.copy_file,
      config: z.object({
        path: z.json().default(""),
        folder: z.json().default(""),
        name: z.json().default(""),
        conflict: z.enum(moveConflicts).default("rename"),
      }),
      fields: [pathField, ...destinationFields],
      validate: requirePath,
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal, scope: writeScope };
        const source = pathOf(config.path, "a file path");
        const copied = await callDropbox(call, {
          path: "/files/copy_v2",
          args: {
            from_path: source,
            to_path: await destinationOf(call, source, config),
            autorename: config.conflict === "rename",
          },
        });
        return { output: metadataOf(copied) };
      },
    },
    move_file: {
      label: "Move File",
      description: "Move a file or folder to another folder, rename it, or both.",
      keyPrefix: "dropbox_move",
      install: "account",
      docs: { result: `${dropboxFileDocs} This is the file in its new place.` },
      output: fileOutput,
      sample: dropboxSamples.move_file,
      config: z.object({
        path: z.json().default(""),
        folder: z.json().default(""),
        name: z.json().default(""),
        conflict: z.enum(moveConflicts).default("rename"),
      }),
      fields: [pathField, ...destinationFields],
      validate: (config) => {
        if (isBlank(config.path)) return "Enter a file path.";
        return isBlank(config.folder) && isBlank(config.name)
          ? "Enter a destination folder, a new name, or both."
          : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal, scope: writeScope };
        const source = pathOf(config.path, "a file path");
        if (isBlank(config.folder) && isBlank(config.name)) {
          throw new Error("Enter a destination folder, a new name, or both.");
        }
        const moved = await callDropbox(call, {
          path: "/files/move_v2",
          args: {
            from_path: source,
            to_path: await destinationOf(call, source, config),
            autorename: config.conflict === "rename",
          },
        });
        return { output: metadataOf(moved) };
      },
    },
    delete_file: {
      label: "Delete File",
      description: "Delete a file, or a folder with everything in it.",
      keyPrefix: "dropbox_delete",
      install: "account",
      docs: {
        result: `${dropboxFileDocs} This is what was deleted. Dropbox keeps deleted files for 30 days or longer, depending on the plan, and they can be restored on dropbox.com until then.`,
      },
      output: fileOutput,
      sample: dropboxSamples.delete_file,
      config: z.object({ path: z.json().default("") }),
      fields: [pathField],
      validate: requirePath,
      run: async ({ config, installed, http, signal }) => ({
        output: metadataOf(
          await callDropbox(
            { http, installed, signal, scope: writeScope },
            { path: "/files/delete_v2", args: { path: pathOf(config.path, "a file path") } },
          ),
        ),
      }),
    },
    share_file: {
      label: "Share File",
      description: "Get a link to a file or folder, list the links, or remove one.",
      keyPrefix: "dropbox_share",
      install: "account",
      docs: {
        result:
          "Get a link: { url, directUrl, id, name, path, isFolder, visibility, expires, created }. A file that already has a link gets that link back, with created set to false, when its audience and any expiry asked for match. Otherwise the step fails. directUrl downloads the file instead of showing a preview. List: { links, count, hasMore }. Remove: { removed, url }.",
      },
      output: shareOutput,
      sample: dropboxSamples.share_file,
      config: z.object({
        action: z.enum(shareActions).default("create"),
        path: z.json().default(""),
        audience: z.enum(["public", "team"]).default("public"),
        expires: z.json().default(""),
        url: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "action",
          label: "Action",
          options: [
            { value: "create", label: "Get a link" },
            { value: "list", label: "List links" },
            { value: "remove", label: "Remove a link" },
          ],
        },
        {
          ...pathField,
          help: "The path or the id of the file or folder. For List links, leave empty for every link in the account.",
          showWhen: { field: "action", equals: ["create", "list"] },
        },
        {
          kind: "select",
          name: "audience",
          label: "Who can open it",
          options: [
            { value: "public", label: "Anyone with the link" },
            { value: "team", label: "Only people in the Dropbox team" },
          ],
          help: "Anyone with the link lets everyone who gets the link open the file without signing in. Use it only for files that are safe to publish.",
          showWhen: { field: "action", equals: ["create"] },
        },
        {
          kind: "text",
          name: "expires",
          label: "Expires",
          placeholder: "2026-12-31",
          help: "Optional. A date after which the link stops working. Needs a paid Dropbox plan.",
          showWhen: { field: "action", equals: ["create"] },
        },
        {
          kind: "text",
          name: "url",
          label: "Link",
          placeholder: "https://www.dropbox.com/scl/fi/...",
          help: "The shared link to remove, as returned by Get a link or List links.",
          showWhen: { field: "action", equals: ["remove"] },
        },
      ],
      validate: (config) => {
        if (config.action === "remove") return isBlank(config.url) ? "Enter the link." : null;
        return config.action !== "list" && isBlank(config.path) ? "Enter a file path." : null;
      },
      run: async ({ config, installed, http, signal }): Promise<NodeResult> => {
        const call = { http, installed, signal, scope: sharingWriteScope };
        const reading = { ...call, scope: sharingReadScope };
        if (config.action === "remove") {
          const url = urlOf(config.url).toString();
          await callDropbox(call, { path: "/sharing/revoke_shared_link", args: { url } });
          return { output: { removed: true, url } };
        }
        if (config.action === "list") {
          const listed = await callDropbox(reading, {
            path: "/sharing/list_shared_links",
            args: isBlank(config.path)
              ? {}
              : { path: pathOf(config.path, "a file path"), direct_only: true },
          });
          const record = isRecord(listed) ? listed : {};
          const links = (Array.isArray(record.links) ? record.links : []).map(linkOf);
          return { output: { links, count: links.length, hasMore: record.has_more === true } };
        }
        const path = pathOf(config.path, "a file path");
        const expires = expiresOf(config.expires);
        const response = await requestDropbox(call, {
          path: "/sharing/create_shared_link_with_settings",
          args: {
            path,
            settings: {
              audience: config.audience,
              access: "viewer",
              ...(expires ? { expires } : {}),
            },
          },
        });
        if (response.status < 400) return { output: { ...linkOf(response.body), created: true } };
        if (
          response.status !== 409 ||
          !errorSummaryOf(response).startsWith("shared_link_already_exists")
        ) {
          throw new Error(failureOf(response, call.scope));
        }
        const listed = await callDropbox(reading, {
          path: "/sharing/list_shared_links",
          args: { path, direct_only: true },
        });
        const links = isRecord(listed) && Array.isArray(listed.links) ? listed.links : [];
        if (!links.length) {
          throw new Error("Dropbox says this file has a link, but did not return it.");
        }
        const existing = links
          .map(linkOf)
          .find((link) => isAsAsked(link, config.audience, expires));
        if (!existing) {
          throw new Error(
            "This file already has a link with a different audience or expiry than asked for. Remove that link first, or set Who can open it and Expires to match it. List links shows both.",
          );
        }
        return { output: { ...existing, created: false } };
      },
    },
    get_temporary_link: {
      label: "Get Temporary Link",
      description: "Get a direct link to a file’s content that works for four hours.",
      keyPrefix: "dropbox_link",
      install: "account",
      docs: {
        result: `{ link, file }. link opens the content itself, with no sign-in and no preview page, and stops working after four hours. Use it to hand a file of any size to another service without sharing it. file is ${dropboxFileDocs}`,
      },
      output: temporaryLinkOutput,
      sample: dropboxSamples.get_temporary_link,
      config: z.object({ path: z.json().default("") }),
      fields: [pathField],
      validate: requirePath,
      run: async ({ config, installed, http, signal }) => {
        const body = await callDropbox(
          { http, installed, signal, scope: readScope },
          {
            path: "/files/get_temporary_link",
            args: { path: pathOf(config.path, "a file path") },
          },
        );
        const link = isRecord(body) ? stringOf(body.link) : null;
        if (!link) throw new Error("Dropbox did not return a link.");
        return { output: { link, file: metadataOf(body) } };
      },
    },
    save_url: {
      label: "Save URL",
      description: "Have Dropbox download a URL straight into a folder.",
      keyPrefix: "dropbox_save_url",
      install: "account",
      docs: {
        result: `{ completed, jobId, file }. Dropbox fetches the URL itself, so the file never passes through this server and can be larger than a node can hold. The node waits for Dropbox to finish. When it takes longer than the wait, completed is false and file is empty, and Dropbox carries on in the background. file is ${dropboxFileDocs}`,
      },
      output: savedUrlOutput,
      sample: dropboxSamples.save_url,
      config: z.object({
        url: z.json().default(""),
        folder: z.json().default(""),
        name: z.json().default(""),
        wait: z.json().default("60"),
      }),
      fields: [
        {
          kind: "text",
          name: "url",
          label: "URL",
          placeholder: "https://example.com/files/report.pdf",
        },
        folderField,
        {
          kind: "text",
          name: "name",
          label: "File name",
          help: "Optional. Taken from the end of the URL when left empty.",
        },
        {
          kind: "text",
          name: "wait",
          label: "Wait",
          placeholder: "60",
          help: `How many seconds to wait for Dropbox to finish, from 0 to ${maxSaveWaitSeconds}.`,
        },
      ],
      validate: (config) => (isBlank(config.url) ? "Enter a URL." : null),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal, scope: writeScope };
        const url = urlOf(config.url);
        const waitMs = waitSecondsOf(config.wait) * 1000;
        const name = isBlank(config.name)
          ? inferredNameOf(decodedNameOf(baseNameOf(url.pathname))) || "download"
          : nameOf(config.name, "a file name");
        let status = await callDropbox(call, {
          path: "/files/save_url",
          args: {
            path: joinPath(folderPathOf(config.folder, "a folder"), name),
            url: url.toString(),
          },
        });
        const jobId = isRecord(status) ? stringOf(status.async_job_id) : null;
        for (let waited = 0; ; waited += savePollMs) {
          const tag = isRecord(status) ? status[".tag"] : null;
          if (tag === "complete") {
            return { output: { completed: true, jobId, file: summaryOf(status) } };
          }
          if (tag === "failed") {
            const reason =
              isRecord(status) && isRecord(status.failed) ? stringOf(status.failed[".tag"]) : null;
            throw new Error(
              reason === "download_failed" || !reason
                ? "Dropbox could not download that URL."
                : `Dropbox could not save the URL: ${reason}.`,
            );
          }
          if (!jobId || waited >= waitMs) {
            return { output: { completed: false, jobId, file: null } };
          }
          await sleep(savePollMs, signal);
          status = await callDropbox(call, {
            path: "/files/save_url/check_job_status",
            args: { async_job_id: jobId },
          });
        }
      },
    },
    get_account: {
      label: "Get Account",
      description: "Read the Dropbox account and how much of its storage is used.",
      keyPrefix: "dropbox_account",
      install: "account",
      docs: {
        result:
          "{ accountId, name, email, country, accountType, usedBytes, allocatedBytes, usedPercent }. On a team plan, allocatedBytes is the storage of the whole team.",
      },
      output: accountOutput,
      sample: dropboxSamples.get_account,
      config: z.object({}),
      fields: [],
      run: async ({ installed, http, signal }) => {
        const call = { http, installed, signal, scope: accountScope };
        const [account, usage] = await Promise.all([
          callDropbox(call, { path: "/users/get_current_account" }),
          callDropbox(call, { path: "/users/get_space_usage" }),
        ]);
        const profile = isRecord(account) ? account : {};
        const space = isRecord(usage) ? usage : {};
        const allocation = isRecord(space.allocation) ? space.allocation : {};
        const used = typeof space.used === "number" ? space.used : null;
        const allocated = typeof allocation.allocated === "number" ? allocation.allocated : null;
        return {
          output: {
            accountId: stringOf(profile.account_id),
            name: isRecord(profile.name) ? stringOf(profile.name.display_name) : null,
            email: stringOf(profile.email),
            country: stringOf(profile.country),
            accountType: isRecord(profile.account_type)
              ? stringOf(profile.account_type[".tag"])
              : null,
            usedBytes: used,
            allocatedBytes: allocated,
            usedPercent:
              used !== null && allocated ? Math.round((used / allocated) * 1000) / 10 : null,
          },
        };
      },
    },
  },
});
