import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, NodeResult } from "../contract.ts";
import { isTextMimeType, textOfBytes } from "../files.ts";
import { googleHttpAuth } from "../google/api.ts";
import { accountOf, googleAuthorizeUrl, googleTokenUrl, isRecord } from "../google/api.ts";
import { googleSetup } from "../google/setup.ts";
import { isEnclosedQuery } from "../search-query.ts";
import { callDrive, downloadDrive, downloadDriveFile, driveUploadBase } from "./api.ts";
import type { DriveCall } from "./api.ts";
import {
  assertDownloadSize,
  conversions,
  contentOf,
  emailOf,
  exportFormats,
  exportedNameOf,
  fileFields,
  fileSizeOf,
  folderMimeType,
  googleAppsPrefix,
  headerMimeTypeOf,
  idOf,
  isBlank,
  mimeTypeOf,
  multipartOf,
  nameOf,
  nativeExports,
  optionalIdOf,
  permissionOf,
  stringOf,
  summaryOf,
  usesFullText,
} from "./files.ts";
import { downloadOutput, fileOutput, searchOutput, shareOutput } from "./outputs.ts";
import { driveSamples } from "./samples.ts";
import { pollFiles } from "./triggers.ts";
import { uploadInChunks } from "./upload.ts";

const defaultScope = "https://www.googleapis.com/auth/drive";
const maxSearchResults = 100;
const readScope = "drive.readonly";
const writeScope = "drive";

const intervals = ["1", "5", "15", "30", "60"] as const;
const fileKinds = ["files", "folders", "any"] as const;
const updateActions = ["rename", "move", "star", "unstar", "trash", "untrash"] as const;
const shareActions = ["add_user", "add_link", "list", "remove"] as const;
const roles = ["reader", "commenter", "writer"] as const;

const fileIdField: FieldSpec = {
  kind: "text",
  name: "fileId",
  label: "File ID",
  placeholder: "{{ trigger.body.fileId }}",
  help: "The Drive ID or the link of the file or folder, as returned by Search Files or Get File.",
};

const folderIdField: FieldSpec = {
  kind: "text",
  name: "folderId",
  label: "Folder ID",
  help: "Optional. The ID or link of a folder. Leave empty for My Drive.",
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

const contentField: FieldSpec = {
  kind: "textarea",
  name: "content",
  label: "Content",
  rows: 8,
  placeholder: "{{ nodes.download.output.file }}",
  help: "Text, or a file from a Download File node.",
};

const contentTypeField: FieldSpec = {
  kind: "text",
  name: "mimeType",
  label: "Content type",
  placeholder: "text/plain",
  help: "Optional. Taken from the file when you pass one, otherwise text/plain.",
};

const driveFileDocs =
  "{ id, name, mimeType, isFolder, size, parents, trashed, starred, shared, driveId, owners, createdTime, modifiedTime, webViewLink, md5Checksum } of the file.";

function limitOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) return 10;
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1 || count > maxSearchResults) {
    throw new Error(`Max results must be a whole number from 1 to ${maxSearchResults}.`);
  }
  return count;
}

function fileQuery(extra: Record<string, string> = {}) {
  return { supportsAllDrives: "true", fields: fileFields, ...extra };
}

async function storedMimeTypeOf(call: Omit<DriveCall, "request">, id: string) {
  const file = await callDrive({
    ...call,
    request: {
      path: `/files/${id}`,
      query: { supportsAllDrives: "true", fields: "mimeType" },
    },
  });
  const mimeType = isRecord(file) ? stringOf(file.mimeType) : null;
  return mimeType && !mimeType.startsWith(googleAppsPrefix) ? mimeType : null;
}

export const drivePlugin = definePlugin({
  id: "drive",
  name: "Google Drive",
  description: "Search, read, upload, organize and share files in Google Drive.",
  icon: "GoogleDriveLogo",
  hosts: ["www.googleapis.com", "oauth2.googleapis.com", "openidconnect.googleapis.com"],
  installs: {
    account: {
      httpAuth: googleHttpAuth,
      label: "Google Drive account",
      description: "Search, read, upload and share files in one Google Drive.",
      setupGuide: "/plugins/google-drive/#set-up",
      setup: googleSetup({ name: "Google Drive API", id: "drive.googleapis.com" }),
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
        apiName: "Google Drive API",
        managedClient: "google",
        authorizeUrl: googleAuthorizeUrl,
        tokenUrl: googleTokenUrl,
        defaultScopes: [defaultScope],
        requiredScopes: ["openid", "email"],
        authorizeParams: { access_type: "offline", prompt: "consent" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    new_file: {
      kind: "poll",
      label: "New File",
      description: "Start the workflow when a file or folder is added to Google Drive.",
      keyPrefix: "drive_new_file",
      install: "account",
      docs: {
        result: `${driveFileDocs} The content is not downloaded, so add a Download File node to read it. It starts for files you create or upload and for files in shared drives you can open. Files added while the workflow is off are skipped.`,
      },
      output: fileOutput,
      sample: driveSamples.get_file,
      config: z.object({
        folderId: z.json().default(""),
        kind: z.enum(fileKinds).default("files"),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        {
          ...folderIdField,
          help: "Optional. Only files added directly to this folder start the workflow. Leave empty for the whole Drive.",
        },
        {
          kind: "select",
          name: "kind",
          label: "Watch for",
          options: [
            { value: "files", label: "Files" },
            { value: "folders", label: "Folders" },
            { value: "any", label: "Files and folders" },
          ],
        },
        intervalField,
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, installed, http, signal, state, limit }) =>
        pollFiles(
          { http, installed, signal, scope: readScope },
          {
            field: "createdTime",
            kind: config.kind,
            folder: optionalIdOf(config.folderId, "a folder ID"),
            fileId: null,
            state,
            limit,
          },
        ),
    },
    file_updated: {
      kind: "poll",
      label: "File Updated",
      description: "Start the workflow when a file in Google Drive is created or changed.",
      keyPrefix: "drive_file_updated",
      install: "account",
      docs: {
        result: `${driveFileDocs} The content is not downloaded, so add a Download File node to read it. It also starts for files that were just created, and once per check while a file keeps changing. Changes made while the workflow is off are skipped.`,
      },
      output: fileOutput,
      sample: driveSamples.update_file_content,
      config: z.object({
        fileId: z.json().default(""),
        folderId: z.json().default(""),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        {
          ...fileIdField,
          placeholder: "https://drive.google.com/file/d/…/view",
          help: "Optional. The ID or the link of one file to watch. Leave empty to watch every file.",
        },
        {
          ...folderIdField,
          help: "Optional. Only files directly in this folder start the workflow. Not used when a file is given.",
        },
        intervalField,
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, installed, http, signal, state, limit }) =>
        pollFiles(
          { http, installed, signal, scope: readScope },
          {
            field: "modifiedTime",
            kind: "files",
            folder: optionalIdOf(config.folderId, "a folder ID"),
            fileId: optionalIdOf(config.fileId, "a file ID"),
            state,
            limit,
          },
        ),
    },
  },
  actions: {
    search_files: {
      label: "Search Files",
      description: "Find files and folders with a Drive search.",
      keyPrefix: "drive_search",
      install: "account",
      docs: {
        result:
          "{ files, count, hasMore }. Each file is { id, name, mimeType, isFolder, size, parents, trashed, starred, shared, driveId, owners, createdTime, modifiedTime, webViewLink, md5Checksum }.",
      },
      output: searchOutput,
      sample: driveSamples.search_files,
      config: z.object({
        query: z.json().default(""),
        folderId: z.json().default(""),
        includeTrashed: z.enum(["no", "yes"]).default("no"),
        maxResults: z.json().default("10"),
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "name contains 'invoice' and mimeType = 'application/pdf'",
          help: "A Google Drive search query. Leave empty for the most recently changed files. Drive sorts a fullText search by relevance instead.",
        },
        folderIdField,
        {
          kind: "select",
          name: "includeTrashed",
          label: "Trashed files",
          options: [
            { value: "no", label: "Leave out" },
            { value: "yes", label: "Include" },
          ],
        },
        {
          kind: "text",
          name: "maxResults",
          label: "Max results",
          placeholder: "10",
          help: `From 1 to ${maxSearchResults}.`,
        },
      ],
      run: async ({ config, installed, http, signal }) => {
        const limit = limitOf(config.maxResults);
        const query = textOf(config.query).trim();
        if (!isEnclosedQuery(query, { strictQuotes: true })) {
          throw new Error("The search has a quote or parenthesis without its pair.");
        }
        const folder = optionalIdOf(config.folderId, "a folder ID");
        const conditions = [
          ...(query ? [`(${query})`] : []),
          ...(folder ? [`'${folder}' in parents`] : []),
          ...(config.includeTrashed === "yes" ? [] : ["trashed = false"]),
        ];
        const listed = await callDrive({
          http,
          installed,
          signal,
          scope: readScope,
          request: {
            path: "/files",
            query: {
              pageSize: String(limit),
              ...(usesFullText(query) ? {} : { orderBy: "modifiedTime desc" }),
              corpora: "allDrives",
              supportsAllDrives: "true",
              includeItemsFromAllDrives: "true",
              fields: `nextPageToken,files(${fileFields})`,
              ...(conditions.length > 0 ? { q: conditions.join(" and ") } : {}),
            },
          },
        });
        const record = isRecord(listed) ? listed : {};
        const files = (Array.isArray(record.files) ? record.files : []).map(summaryOf);
        return {
          output: { files, count: files.length, hasMore: typeof record.nextPageToken === "string" },
        };
      },
    },
    get_file: {
      label: "Get File",
      description: "Read the details of one file or folder.",
      keyPrefix: "drive_get",
      install: "account",
      docs: { result: driveFileDocs },
      output: fileOutput,
      sample: driveSamples.get_file,
      config: z.object({ fileId: z.json().default("") }),
      fields: [fileIdField],
      validate: (config) => (isBlank(config.fileId) ? "Enter a file ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const file = await callDrive({
          http,
          installed,
          signal,
          scope: readScope,
          request: { path: `/files/${idOf(config.fileId, "a file ID")}`, query: fileQuery() },
        });
        return { output: summaryOf(file) };
      },
    },
    download_file: {
      label: "Download File",
      description: "Get the content of a file, or export a Google Doc, Sheet or Slides file.",
      keyPrefix: "drive_download",
      install: "account",
      docs: {
        result:
          "{ id, name, mimeType, size, file } where file is a file that other nodes accept. With text output, { id, name, mimeType, size, text } instead, for text up to 5 MB.",
      },
      output: downloadOutput,
      sample: driveSamples.download_file,
      config: z.object({
        fileId: z.json().default(""),
        returnAs: z.enum(["file", "text"]).default("file"),
        exportAs: z
          .enum(["default", ...Object.keys(exportFormats)] as [string, ...string[]])
          .default("default"),
      }),
      fields: [
        fileIdField,
        {
          kind: "select",
          name: "returnAs",
          label: "Return",
          options: [
            { value: "file", label: "A file" },
            { value: "text", label: "Text" },
          ],
          help: "A file works for any type and can be passed to Create File, Update File Content or other nodes. Text only works for text-based files.",
        },
        {
          kind: "select",
          name: "exportAs",
          label: "Export Google files as",
          options: [
            { value: "default", label: "Automatic" },
            { value: "text", label: "Plain text" },
            { value: "markdown", label: "Markdown (Docs)" },
            { value: "html", label: "HTML (Docs)" },
            { value: "csv", label: "CSV (Sheets)" },
            { value: "pdf", label: "PDF" },
            { value: "docx", label: "Word (Docs)" },
            { value: "xlsx", label: "Excel (Sheets)" },
            { value: "pptx", label: "PowerPoint (Slides)" },
            { value: "png", label: "PNG (Drawings)" },
            { value: "svg", label: "SVG (Drawings)" },
          ],
          help: "Only used for Google Docs, Sheets, Slides and Drawings. Automatic gives text for Docs and Slides, CSV for Sheets and PNG for Drawings.",
        },
      ],
      validate: (config) => (isBlank(config.fileId) ? "Enter a file ID." : null),
      run: async ({ config, installed, http, signal, limits }) => {
        const call = { http, installed, signal, scope: readScope };
        const id = idOf(config.fileId, "a file ID");
        const info = summaryOf(
          await callDrive({
            ...call,
            request: {
              path: `/files/${id}`,
              query: { supportsAllDrives: "true", fields: "id,name,mimeType,size" },
            },
          }),
        );
        const mimeType = stringOf(info.mimeType) ?? "";
        const name = stringOf(info.name) ?? id;
        if (mimeType === folderMimeType) {
          throw new Error(
            "That is a folder. Use Search Files with its ID as the folder to list what is inside.",
          );
        }
        const native = nativeExports[mimeType];
        if (mimeType.startsWith(googleAppsPrefix) && !native) {
          throw new Error(`${mimeType} files cannot be downloaded.`);
        }
        let resultName = name;
        let resultType = mimeType;
        let request: DriveCall["request"] = {
          path: `/files/${id}`,
          query: { alt: "media", supportsAllDrives: "true" },
        };
        if (native) {
          const key = config.exportAs === "default" ? native.fallback : config.exportAs;
          const format = exportFormats[key];
          if (!format || !native.allowed.includes(key)) {
            throw new Error(`A ${native.label} can be exported as ${native.allowed.join(", ")}.`);
          }
          resultName = exportedNameOf(name, format);
          resultType = format.mimeType;
          request = { path: `/files/${id}/export`, query: { mimeType: format.mimeType } };
        }
        const base = { id, name: resultName, mimeType: resultType };
        if (config.returnAs === "text") {
          if (!isTextMimeType(resultType)) {
            throw new Error(`${resultName} is not a text file. Return it as a file instead.`);
          }
          if (!native) assertDownloadSize(fileSizeOf(info), limits.maxHttpResponseBytes);
          const downloaded = (await downloadDrive({ ...call, request })).bytes;
          return {
            output: { ...base, size: downloaded.byteLength, text: textOfBytes(downloaded) },
          };
        }
        if (!native) assertDownloadSize(fileSizeOf(info), limits.maxFileBytes);
        const file = await downloadDriveFile(
          { ...call, request },
          { name: resultName, mimeType: resultType },
        );
        return { output: { ...base, size: file.size, file } };
      },
    },
    create_file: {
      label: "Create File",
      description: "Upload a new file from text or from another node’s file.",
      keyPrefix: "drive_create",
      install: "account",
      docs: { result: `${driveFileDocs} Text content up to 5 MB, or a file from another node.` },
      output: fileOutput,
      sample: driveSamples.create_file,
      config: z.object({
        name: z.json().default(""),
        content: z.json().default(""),
        mimeType: z.json().default(""),
        folderId: z.json().default(""),
        convert: z.enum(["none", "document", "spreadsheet"]).default("none"),
      }),
      fields: [
        {
          kind: "text",
          name: "name",
          label: "File name",
          placeholder: "report-{{ trigger.body.month }}.csv",
          help: "Optional when the content is a file that already has a name.",
        },
        contentField,
        contentTypeField,
        folderIdField,
        {
          kind: "select",
          name: "convert",
          label: "Convert to",
          options: [
            { value: "none", label: "Keep as uploaded" },
            { value: "document", label: "Google Doc" },
            { value: "spreadsheet", label: "Google Sheet" },
          ],
          help: "For a Sheet, upload CSV with the content type text/csv. For a Doc, upload text, HTML or a Word file.",
        },
      ],
      validate: (config) =>
        isBlank(config.name) && isBlank(config.content)
          ? "Enter a file name or some content."
          : null,
      run: async ({ config, installed, http, signal, limits, files }) => {
        const content = isBlank(config.content)
          ? null
          : await contentOf(config.content, limits, files);
        const name = isBlank(config.name) ? content?.name : nameOf(config.name, "a file name");
        if (!name) throw new Error("Enter a file name.");
        const folder = optionalIdOf(config.folderId, "a folder ID");
        const declared = mimeTypeOf(config.mimeType);
        const converted = conversions[config.convert];
        const metadata = {
          name,
          ...(folder ? { parents: [folder] } : {}),
          ...(converted
            ? { mimeType: converted }
            : declared && !content
              ? { mimeType: declared }
              : {}),
        };
        const call = { http, installed, signal, scope: writeScope };
        if (!content) {
          const created = await callDrive({
            ...call,
            request: { method: "POST", path: "/files", query: fileQuery(), json: metadata },
          });
          return { output: summaryOf(created) };
        }
        const mimeType = declared ?? content.mimeType ?? "text/plain";
        if (content.file) {
          const created = await uploadInChunks({
            call,
            files,
            method: "POST",
            path: "/files",
            query: fileQuery(),
            metadata,
            mimeType,
            file: content.file,
          });
          return { output: summaryOf(created) };
        }
        const upload = multipartOf(metadata, mimeType, content.bytes);
        const created = await callDrive({
          ...call,
          request: {
            method: "POST",
            base: driveUploadBase,
            path: "/files",
            query: fileQuery({ uploadType: "multipart" }),
            headers: { "Content-Type": upload.contentType },
            bodyBytes: upload.bytes,
          },
        });
        return { output: summaryOf(created) };
      },
    },
    update_file_content: {
      label: "Update File Content",
      description: "Replace the content of an existing file.",
      keyPrefix: "drive_overwrite",
      install: "account",
      docs: { result: `${driveFileDocs} Text content up to 5 MB, or a file from another node.` },
      output: fileOutput,
      sample: driveSamples.update_file_content,
      config: z.object({
        fileId: z.json().default(""),
        content: z.json().default(""),
        mimeType: z.json().default(""),
      }),
      fields: [
        fileIdField,
        contentField,
        {
          ...contentTypeField,
          help: "Optional. Taken from the file when you pass one, otherwise the type the file already has.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.fileId)) return "Enter a file ID.";
        return isBlank(config.content) ? "Enter the new content." : null;
      },
      run: async ({ config, installed, http, signal, limits, files }) => {
        const id = idOf(config.fileId, "a file ID");
        if (isBlank(config.content)) {
          throw new Error("Enter the new content. A blank value would empty the file.");
        }
        const content = await contentOf(config.content, limits, files);
        const call = { http, installed, signal, scope: writeScope };
        const mimeType = headerMimeTypeOf(
          mimeTypeOf(config.mimeType) ??
            content.mimeType ??
            (await storedMimeTypeOf(call, id)) ??
            "text/plain",
        );
        if (content.file) {
          const updated = await uploadInChunks({
            call,
            files,
            method: "PATCH",
            path: `/files/${id}`,
            query: fileQuery(),
            metadata: {},
            mimeType,
            file: content.file,
          });
          return { output: summaryOf(updated) };
        }
        const updated = await callDrive({
          ...call,
          request: {
            method: "PATCH",
            base: driveUploadBase,
            path: `/files/${id}`,
            query: fileQuery({ uploadType: "media" }),
            headers: { "Content-Type": mimeType },
            bodyBytes: content.bytes,
          },
        });
        return { output: summaryOf(updated) };
      },
    },
    create_folder: {
      label: "Create Folder",
      description: "Create a folder.",
      keyPrefix: "drive_folder",
      install: "account",
      docs: { result: driveFileDocs },
      output: fileOutput,
      sample: driveSamples.create_folder,
      config: z.object({ name: z.json().default(""), folderId: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "name",
          label: "Folder name",
          placeholder: "Invoices {{ trigger.body.year }}",
        },
        { ...folderIdField, label: "Parent folder ID" },
      ],
      validate: (config) => (isBlank(config.name) ? "Enter a folder name." : null),
      run: async ({ config, installed, http, signal }) => {
        const parent = optionalIdOf(config.folderId, "a parent folder ID");
        const created = await callDrive({
          http,
          installed,
          signal,
          scope: writeScope,
          request: {
            method: "POST",
            path: "/files",
            query: fileQuery(),
            json: {
              name: nameOf(config.name, "a folder name"),
              mimeType: folderMimeType,
              ...(parent ? { parents: [parent] } : {}),
            },
          },
        });
        return { output: summaryOf(created) };
      },
    },
    copy_file: {
      label: "Copy File",
      description: "Make a copy of a file.",
      keyPrefix: "drive_copy",
      install: "account",
      docs: { result: driveFileDocs },
      output: fileOutput,
      sample: driveSamples.copy_file,
      config: z.object({
        fileId: z.json().default(""),
        name: z.json().default(""),
        folderId: z.json().default(""),
      }),
      fields: [
        fileIdField,
        {
          kind: "text",
          name: "name",
          label: "Name of the copy",
          help: "Optional. Defaults to “Copy of” and the original name.",
        },
        { ...folderIdField, label: "Destination folder ID" },
      ],
      validate: (config) => (isBlank(config.fileId) ? "Enter a file ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = idOf(config.fileId, "a file ID");
        const parent = optionalIdOf(config.folderId, "a destination folder ID");
        const copied = await callDrive({
          http,
          installed,
          signal,
          scope: writeScope,
          request: {
            method: "POST",
            path: `/files/${id}/copy`,
            query: fileQuery(),
            json: {
              ...(isBlank(config.name) ? {} : { name: nameOf(config.name, "a name") }),
              ...(parent ? { parents: [parent] } : {}),
            },
          },
        });
        return { output: summaryOf(copied) };
      },
    },
    update_file: {
      label: "Update File",
      description: "Rename, move, star, trash or restore a file or folder.",
      keyPrefix: "drive_update",
      install: "account",
      docs: {
        result: `${driveFileDocs} Trash only moves the file to Trash, where Drive deletes it after 30 days.`,
      },
      output: fileOutput,
      sample: driveSamples.update_file,
      config: z.object({
        fileId: z.json().default(""),
        action: z.enum(updateActions).default("rename"),
        name: z.json().default(""),
        folderId: z.json().default(""),
      }),
      fields: [
        fileIdField,
        {
          kind: "select",
          name: "action",
          label: "Action",
          options: [
            { value: "rename", label: "Rename" },
            { value: "move", label: "Move to a folder" },
            { value: "star", label: "Star" },
            { value: "unstar", label: "Remove star" },
            { value: "trash", label: "Move to Trash" },
            { value: "untrash", label: "Restore from Trash" },
          ],
        },
        {
          kind: "text",
          name: "name",
          label: "New name",
          showWhen: { field: "action", equals: ["rename"] },
        },
        {
          ...folderIdField,
          label: "Destination folder ID",
          help: "The ID or link of the folder to move the file into.",
          showWhen: { field: "action", equals: ["move"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.fileId)) return "Enter a file ID.";
        if (config.action === "rename" && isBlank(config.name)) return "Enter the new name.";
        return config.action === "move" && isBlank(config.folderId)
          ? "Enter the destination folder ID."
          : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal, scope: writeScope };
        const id = idOf(config.fileId, "a file ID");
        const patch = (json: JsonValue, extra: Record<string, string> = {}) =>
          callDrive({
            ...call,
            request: { method: "PATCH", path: `/files/${id}`, query: fileQuery(extra), json },
          });
        if (config.action === "rename") {
          return { output: summaryOf(await patch({ name: nameOf(config.name, "the new name") })) };
        }
        if (config.action === "move") {
          const destination = idOf(config.folderId, "the destination folder ID");
          const current = await callDrive({
            ...call,
            request: {
              path: `/files/${id}`,
              query: { supportsAllDrives: "true", fields: "parents" },
            },
          });
          const parents =
            isRecord(current) && Array.isArray(current.parents) ? current.parents : [];
          const removable = parents.filter(
            (parent) => typeof parent === "string" && parent !== destination,
          );
          const moved = await patch(
            {},
            {
              addParents: destination,
              ...(removable.length > 0 ? { removeParents: removable.join(",") } : {}),
            },
          );
          return { output: summaryOf(moved) };
        }
        const changes = {
          star: { starred: true },
          unstar: { starred: false },
          trash: { trashed: true },
          untrash: { trashed: false },
        };
        return { output: summaryOf(await patch(changes[config.action])) };
      },
    },
    share_file: {
      label: "Share File",
      description:
        "Share a file with a person or with anyone who has the link, or manage who has access.",
      keyPrefix: "drive_share",
      install: "account",
      docs: {
        result:
          "Add: { id, type, role, emailAddress, displayName, domain, link } of the new access. List: { permissions, count }. Remove: { removed, permissionId }.",
      },
      output: shareOutput,
      sample: driveSamples.share_file,
      config: z.object({
        fileId: z.json().default(""),
        action: z.enum(shareActions).default("add_user"),
        email: z.json().default(""),
        role: z.enum(roles).default("reader"),
        notify: z.enum(["yes", "no"]).default("yes"),
        message: z.json().default(""),
        permissionId: z.json().default(""),
      }),
      fields: [
        fileIdField,
        {
          kind: "select",
          name: "action",
          label: "Action",
          options: [
            { value: "add_user", label: "Share with a person" },
            { value: "add_link", label: "Anyone with the link (public)" },
            { value: "list", label: "List who has access" },
            { value: "remove", label: "Remove access" },
          ],
          help: "Anyone with the link lets everyone who gets the link open the file without signing in. Use it only for files that are safe to publish.",
        },
        {
          kind: "text",
          name: "email",
          label: "Email address",
          placeholder: "ada@example.com",
          showWhen: { field: "action", equals: ["add_user"] },
        },
        {
          kind: "select",
          name: "role",
          label: "Access",
          options: [
            { value: "reader", label: "Viewer" },
            { value: "commenter", label: "Commenter" },
            { value: "writer", label: "Editor (people only)" },
          ],
          help: "Anyone with the link can only be a viewer or a commenter.",
          showWhen: { field: "action", equals: ["add_user", "add_link"] },
        },
        {
          kind: "select",
          name: "notify",
          label: "Email them",
          options: [
            { value: "yes", label: "Send a notification email" },
            { value: "no", label: "Do not notify" },
          ],
          showWhen: { field: "action", equals: ["add_user"] },
        },
        {
          kind: "textarea",
          name: "message",
          label: "Message",
          rows: 3,
          help: "Optional. Added to the notification email.",
          showWhen: { field: "action", equals: ["add_user"] },
        },
        {
          kind: "text",
          name: "permissionId",
          label: "Permission ID",
          help: "From List who has access. Use anyoneWithLink to stop link sharing.",
          showWhen: { field: "action", equals: ["remove"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.fileId)) return "Enter a file ID.";
        if (config.action === "add_user" && isBlank(config.email)) return "Enter an email address.";
        if (config.action === "add_link" && config.role === "writer") {
          return "Anyone with the link can only be a viewer or a commenter.";
        }
        return config.action === "remove" && isBlank(config.permissionId)
          ? "Enter the permission ID."
          : null;
      },
      run: async ({ config, installed, http, signal }): Promise<NodeResult> => {
        const call = { http, installed, signal, scope: writeScope };
        const id = idOf(config.fileId, "a file ID");
        const permissionFields = "id,type,role,emailAddress,displayName,domain";
        if (config.action === "list") {
          const listed = await callDrive({
            ...call,
            request: {
              path: `/files/${id}/permissions`,
              query: { supportsAllDrives: "true", fields: `permissions(${permissionFields})` },
            },
          });
          const list =
            isRecord(listed) && Array.isArray(listed.permissions) ? listed.permissions : [];
          const permissions = list.map(permissionOf);
          return { output: { permissions, count: permissions.length } };
        }
        if (config.action === "remove") {
          const permissionId = textOf(config.permissionId).trim();
          if (!/^[\w-]+$/.test(permissionId))
            throw new Error(`${permissionId} is not a permission ID.`);
          await callDrive({
            ...call,
            request: {
              method: "DELETE",
              path: `/files/${id}/permissions/${permissionId}`,
              query: { supportsAllDrives: "true" },
            },
          });
          return { output: { removed: true, permissionId } };
        }
        const isLink = config.action === "add_link";
        if (isLink && config.role === "writer") {
          throw new Error("Anyone with the link can only be a viewer or a commenter.");
        }
        const notify = !isLink && config.notify === "yes";
        const granted = await callDrive({
          ...call,
          request: {
            method: "POST",
            path: `/files/${id}/permissions`,
            query: {
              supportsAllDrives: "true",
              fields: permissionFields,
              ...(isLink ? {} : { sendNotificationEmail: notify ? "true" : "false" }),
              ...(notify && !isBlank(config.message)
                ? { emailMessage: textOf(config.message) }
                : {}),
            },
            json: isLink
              ? { type: "anyone", role: config.role }
              : { type: "user", role: config.role, emailAddress: emailOf(config.email) },
          },
        });
        const file = await callDrive({
          ...call,
          scope: readScope,
          request: {
            path: `/files/${id}`,
            query: { supportsAllDrives: "true", fields: "webViewLink" },
          },
        });
        const link = isRecord(file) ? stringOf(file.webViewLink) : null;
        return { output: { ...permissionOf(granted), link } };
      },
    },
  },
});
