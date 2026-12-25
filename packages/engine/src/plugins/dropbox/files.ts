import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isBlank, stringOf } from "../drive/files.ts";
import { isTextMimeType } from "../files.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

const referencePattern = /^(id|rev|ns):[\w:./-]+$/;
const fallbackMimeType = "application/octet-stream";

const mimeTypes: Record<string, string> = {
  txt: "text/plain",
  log: "text/plain",
  md: "text/markdown",
  csv: "text/csv",
  tsv: "text/tab-separated-values",
  html: "text/html",
  htm: "text/html",
  css: "text/css",
  ics: "text/calendar",
  js: "application/javascript",
  json: "application/json",
  xml: "application/xml",
  yaml: "application/yaml",
  yml: "application/yaml",
  sql: "application/sql",
  pdf: "application/pdf",
  rtf: "application/rtf",
  epub: "application/epub+zip",
  zip: "application/zip",
  gz: "application/gzip",
  tar: "application/x-tar",
  "7z": "application/x-7z-compressed",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  heic: "image/heic",
  bmp: "image/bmp",
  tiff: "image/tiff",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  flac: "audio/flac",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
};

export function mimeTypeOfName(name: string) {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
  return Object.hasOwn(mimeTypes, extension)
    ? (mimeTypes[extension] ?? fallbackMimeType)
    : fallbackMimeType;
}

export function isBinaryMimeType(mimeType: string) {
  return mimeType !== fallbackMimeType && !isTextMimeType(mimeType);
}

function homePathOf(text: string) {
  if (!/^https?:\/\//i.test(text)) return text;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`${text} is not a Dropbox path.`);
  }
  if (/(^|\.)dropbox\.com$/i.test(url.hostname) && url.pathname.startsWith("/home")) {
    try {
      return decodeURIComponent(url.pathname.slice("/home".length));
    } catch {
      throw new Error(`${text} is not a Dropbox path, because it has a broken % escape.`);
    }
  }
  throw new Error(
    "A shared link cannot be used as a path. Use the path, such as /Reports/2026.pdf, or the id from another Dropbox node.",
  );
}

function requireNamedSegments(path: string) {
  if (path.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new Error(`${path} is not a Dropbox path, because . and .. are not names.`);
  }
}

export function inferredNameOf(name: string) {
  return name.replace(/[/\\\r\n]/g, "_");
}

export function pathOf(value: JsonValue, label: string) {
  const text = homePathOf(textOf(value).trim());
  if (referencePattern.test(text)) return text;
  if (/[\r\n]/.test(text)) throw new Error(`${label} cannot contain line breaks.`);
  const path = `/${text}`.replace(/\/+/g, "/").replace(/\/$/, "");
  if (!path) throw new Error(`Enter ${label}.`);
  requireNamedSegments(path);
  return path;
}

export function folderPathOf(value: JsonValue, label: string) {
  if (isBlank(value) || textOf(value).trim() === "/") return "";
  return pathOf(value, label);
}

export function joinPath(folder: string, name: string) {
  if (referencePattern.test(folder)) {
    throw new Error(
      "The destination folder has to be a path, such as /Reports, when the name is given.",
    );
  }
  const path = `${folder}/${name}`;
  requireNamedSegments(path);
  return path;
}

export function parentPathOf(path: string) {
  const index = path.lastIndexOf("/");
  return index <= 0 ? "" : path.slice(0, index);
}

export function baseNameOf(path: string) {
  return path.slice(path.lastIndexOf("/") + 1);
}

function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function summaryOf(metadata: JsonValue): JsonRecord {
  const record = isRecord(metadata) ? metadata : {};
  const tag = stringOf(record[".tag"]);
  const type = tag === "folder" || tag === "deleted" ? tag : "file";
  const path = stringOf(record.path_display);
  return {
    id: stringOf(record.id),
    name: stringOf(record.name),
    type,
    isFolder: type === "folder",
    path,
    pathLower: stringOf(record.path_lower),
    parentPath: path ? parentPathOf(path) || "/" : null,
    size: numberOf(record.size),
    rev: stringOf(record.rev),
    contentHash: stringOf(record.content_hash),
    clientModified: stringOf(record.client_modified),
    serverModified: stringOf(record.server_modified),
    isDownloadable: type === "file" ? record.is_downloadable !== false : false,
  };
}

export function metadataOf(body: JsonValue) {
  return summaryOf(isRecord(body) ? (body.metadata ?? null) : null);
}

export function entriesOf(body: JsonValue) {
  return isRecord(body) && Array.isArray(body.entries) ? body.entries : [];
}

export function limitOf(value: JsonValue, fallback: number, max: number, label: string) {
  const text = textOf(value).trim();
  if (!text) return fallback;
  const count = Number(text);
  if (!Number.isInteger(count) || count < 1 || count > max) {
    throw new Error(`${label} must be a whole number from 1 to ${max}.`);
  }
  return count;
}

export function directUrlOf(url: string | null) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("dl", "1");
    return parsed.toString();
  } catch {
    return null;
  }
}

export function linkOf(link: JsonValue): JsonRecord {
  const record = isRecord(link) ? link : {};
  const permissions = isRecord(record.link_permissions) ? record.link_permissions : {};
  const visibility = isRecord(permissions.resolved_visibility)
    ? stringOf(permissions.resolved_visibility[".tag"])
    : null;
  const url = stringOf(record.url);
  return {
    url,
    directUrl: directUrlOf(url),
    id: stringOf(record.id),
    name: stringOf(record.name),
    path: stringOf(record.path_lower),
    isFolder: record[".tag"] === "folder",
    visibility,
    expires: stringOf(record.expires),
  };
}
