import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { PluginFiles } from "../contract.ts";
import { bytesOfText, isFileValue, megabytesOf, mimeHeaderOf } from "../files.ts";
import type { FileValue } from "../files.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

export const folderMimeType = "application/vnd.google-apps.folder";
export const googleAppsPrefix = "application/vnd.google-apps.";

export const fileFields =
  "id,name,mimeType,size,parents,trashed,starred,shared,createdTime,modifiedTime,webViewLink,driveId,md5Checksum,owners(emailAddress)";

const mimeTypePattern = /^[\w!#$&^.+-]+\/[\w!#$&^.+-]+$/;
const idPattern = /^[\w-]+$/;
const uploadOverheadBytes = 4096;

export type ExportFormat = { mimeType: string; extension: string };

export const exportFormats: Record<string, ExportFormat> = {
  text: { mimeType: "text/plain", extension: "txt" },
  markdown: { mimeType: "text/markdown", extension: "md" },
  html: { mimeType: "text/html", extension: "html" },
  csv: { mimeType: "text/csv", extension: "csv" },
  pdf: { mimeType: "application/pdf", extension: "pdf" },
  docx: {
    mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    extension: "docx",
  },
  xlsx: {
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    extension: "xlsx",
  },
  pptx: {
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    extension: "pptx",
  },
  png: { mimeType: "image/png", extension: "png" },
  svg: { mimeType: "image/svg+xml", extension: "svg" },
};

export const nativeExports: Record<string, { label: string; fallback: string; allowed: string[] }> =
  {
    "application/vnd.google-apps.document": {
      label: "Google Doc",
      fallback: "text",
      allowed: ["text", "markdown", "html", "pdf", "docx"],
    },
    "application/vnd.google-apps.spreadsheet": {
      label: "Google Sheet",
      fallback: "csv",
      allowed: ["csv", "pdf", "xlsx"],
    },
    "application/vnd.google-apps.presentation": {
      label: "Google Slides file",
      fallback: "text",
      allowed: ["text", "pdf", "pptx"],
    },
    "application/vnd.google-apps.drawing": {
      label: "Google Drawing",
      fallback: "png",
      allowed: ["png", "svg", "pdf"],
    },
  };

export const conversions = {
  none: null,
  document: "application/vnd.google-apps.document",
  spreadsheet: "application/vnd.google-apps.spreadsheet",
} as const;

export type Content = { mimeType: string | null; name: string | null } & (
  | { bytes: Uint8Array; file: null }
  | { bytes: null; file: FileValue }
);

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function idOf(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter ${label}.`);
  const fromUrl = /^https?:\/\//i.test(text)
    ? (/\/(?:d|folders)\/([\w-]+)/.exec(text)?.[1] ?? /[?&]id=([\w-]+)/.exec(text)?.[1])
    : text;
  if (!fromUrl || !idPattern.test(fromUrl)) {
    throw new Error(
      `${text} is not a Google Drive ID. Use the ID or the link of the file or folder.`,
    );
  }
  return fromUrl;
}

export function optionalIdOf(value: JsonValue, label: string) {
  return isBlank(value) ? null : idOf(value, label);
}

export function mimeTypeOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) return null;
  if (!mimeTypePattern.test(text))
    throw new Error(`${text} is not a valid content type, like text/plain.`);
  return text;
}

export function headerMimeTypeOf(mimeType: string) {
  if (/[^\x20-\x7e]/.test(mimeType)) {
    throw new Error("The content type cannot contain line breaks or control characters.");
  }
  return mimeType;
}

export function usesFullText(query: string) {
  return /\bfullText\b/i.test(query.replace(/(['"])(?:\\.|(?!\1)[^\\])*\1/g, " "));
}

export function nameOf(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter ${label}.`);
  if (/[\r\n]/.test(text)) throw new Error(`${label} cannot contain line breaks.`);
  return text;
}

export function uploadLimitOf(limits: EngineLimits) {
  return limits.maxHttpRequestBytes - uploadOverheadBytes;
}

export function assertUploadSize(bytes: Uint8Array, limits: EngineLimits) {
  if (bytes.byteLength > uploadLimitOf(limits)) {
    throw new Error(
      `The content is larger than ${megabytesOf(limits.maxHttpRequestBytes)} MB, which is the most text a node can upload. Pass a file from another node to upload more.`,
    );
  }
}

export function assertDownloadSize(size: number | null, maxBytes: number) {
  if (size !== null && size > maxBytes) {
    throw new Error(
      `This file is ${(size / 1024 / 1024).toFixed(1)} MB, and a node can download at most ${megabytesOf(maxBytes)} MB.`,
    );
  }
}

export async function contentOf(
  value: JsonValue,
  limits: EngineLimits,
  files: PluginFiles,
): Promise<Content> {
  if (isFileValue(value)) {
    if (value.size > limits.maxFileBytes) {
      throw new Error(
        `${value.name || "The file"} is ${(value.size / 1024 / 1024).toFixed(1)} MB, and a node can upload at most ${megabytesOf(limits.maxFileBytes)} MB.`,
      );
    }
    const described = { mimeType: value.mimeType || null, name: value.name || null };
    if (value.size > uploadLimitOf(limits)) return { ...described, bytes: null, file: value };
    return { ...described, bytes: await files.bytes(value, uploadLimitOf(limits)), file: null };
  }
  const asJson = typeof value === "object" && value !== null;
  const bytes = bytesOfText(textOf(value));
  assertUploadSize(bytes, limits);
  return { bytes, file: null, mimeType: asJson ? "application/json" : null, name: null };
}

export function multipartOf(metadata: JsonRecord, mimeType: string, bytes: Uint8Array) {
  const boundary = `chainos-${crypto.randomUUID()}`;
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${mimeHeaderOf(mimeType)}\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  return {
    contentType: `multipart/related; boundary=${boundary}`,
    bytes: new Uint8Array(Buffer.concat([Buffer.from(head), bytes, Buffer.from(tail)])),
  };
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

function sizeOf(value: JsonValue | undefined) {
  const size = typeof value === "string" ? Number(value) : value;
  return typeof size === "number" && Number.isFinite(size) ? size : null;
}

export function fileSizeOf(file: JsonValue) {
  return isRecord(file) ? sizeOf(file.size) : null;
}

export function summaryOf(file: JsonValue): JsonRecord {
  const record = isRecord(file) ? file : {};
  const owners = Array.isArray(record.owners) ? record.owners : [];
  const mimeType = stringOf(record.mimeType);
  return {
    id: stringOf(record.id),
    name: stringOf(record.name),
    mimeType,
    isFolder: mimeType === folderMimeType,
    size: sizeOf(record.size),
    parents: Array.isArray(record.parents) ? record.parents : [],
    trashed: record.trashed === true,
    starred: record.starred === true,
    shared: record.shared === true,
    driveId: stringOf(record.driveId),
    owners: owners.flatMap((owner) =>
      isRecord(owner) && typeof owner.emailAddress === "string" ? [owner.emailAddress] : [],
    ),
    createdTime: stringOf(record.createdTime),
    modifiedTime: stringOf(record.modifiedTime),
    webViewLink: stringOf(record.webViewLink),
    md5Checksum: stringOf(record.md5Checksum),
  };
}

export function permissionOf(permission: JsonValue): JsonRecord {
  const record = isRecord(permission) ? permission : {};
  return {
    id: stringOf(record.id),
    type: stringOf(record.type),
    role: stringOf(record.role),
    emailAddress: stringOf(record.emailAddress),
    displayName: stringOf(record.displayName),
    domain: stringOf(record.domain),
  };
}

export function exportedNameOf(name: string, format: ExportFormat) {
  return name.toLowerCase().endsWith(`.${format.extension}`) ? name : `${name}.${format.extension}`;
}

const emailPattern = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\.]+(?:\.[^\s@<>(),;:"[\]\\.]+)+$/;

export function emailOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) throw new Error("Enter the email address to share with.");
  if (!emailPattern.test(text)) throw new Error(`${text} is not an email address.`);
  return text;
}
