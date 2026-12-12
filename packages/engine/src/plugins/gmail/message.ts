import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { decodeHeader } from "./mime.ts";

export const summaryHeaders = ["From", "To", "Cc", "Subject", "Date"];

export const replyHeaders = ["From", "To", "Cc", "Reply-To", "Subject", "Message-Id", "References"];

type Part = {
  mimeType: string;
  filename: string;
  data: string | null;
  attachmentId: string | null;
  size: number;
  parts: Part[];
};

function headersOf(payload: JsonValue | undefined) {
  const headers = new Map<string, string>();
  const list = isRecord(payload) && Array.isArray(payload.headers) ? payload.headers : [];
  for (const header of list) {
    if (!isRecord(header) || typeof header.name !== "string" || typeof header.value !== "string")
      continue;
    const name = header.name.toLowerCase();
    if (!headers.has(name)) headers.set(name, header.value);
  }
  return headers;
}

export function headerOf(message: JsonValue, name: string) {
  const payload = isRecord(message) ? message.payload : undefined;
  return headersOf(payload).get(name.toLowerCase());
}

function partOf(value: JsonValue): Part {
  const part = isRecord(value) ? value : {};
  const body = isRecord(part.body) ? part.body : {};
  return {
    mimeType: typeof part.mimeType === "string" ? part.mimeType : "",
    filename: typeof part.filename === "string" ? part.filename : "",
    data: typeof body.data === "string" ? body.data : null,
    attachmentId: typeof body.attachmentId === "string" ? body.attachmentId : null,
    size: typeof body.size === "number" ? body.size : 0,
    parts: Array.isArray(part.parts) ? part.parts.map(partOf) : [],
  };
}

function decodeBody(data: string) {
  return Buffer.from(data, "base64url").toString("utf8");
}

function collect(part: Part, found: { text: string[]; html: string[]; attachments: JsonRecord[] }) {
  if (part.filename && part.attachmentId) {
    found.attachments.push({
      filename: part.filename,
      mimeType: part.mimeType,
      size: part.size,
      attachmentId: part.attachmentId,
    });
  } else if (part.data !== null && part.mimeType === "text/plain") {
    found.text.push(decodeBody(part.data));
  } else if (part.data !== null && part.mimeType === "text/html") {
    found.html.push(decodeBody(part.data));
  }
  for (const child of part.parts) collect(child, found);
}

function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

function labelsOf(message: JsonRecord): JsonValue {
  return Array.isArray(message.labelIds) ? message.labelIds : [];
}

function decodedHeader(message: JsonValue, name: string) {
  const value = headerOf(message, name);
  return value === undefined ? null : decodeHeader(value);
}

export function summaryOf(message: JsonValue): JsonRecord {
  const record = isRecord(message) ? message : {};
  return {
    id: stringOf(record.id),
    threadId: stringOf(record.threadId),
    from: decodedHeader(message, "From"),
    to: decodedHeader(message, "To"),
    cc: decodedHeader(message, "Cc"),
    subject: decodedHeader(message, "Subject"),
    date: headerOf(message, "Date") ?? null,
    snippet: stringOf(record.snippet),
    labelIds: labelsOf(record),
  };
}

export function emailOf(message: JsonValue): JsonRecord {
  const record = isRecord(message) ? message : {};
  const found = { text: [] as string[], html: [] as string[], attachments: [] as JsonRecord[] };
  collect(partOf(record.payload ?? null), found);
  return {
    ...summaryOf(message),
    messageId: headerOf(message, "Message-Id") ?? null,
    text: found.text.join("\n"),
    html: found.html.join("\n"),
    attachments: found.attachments,
    receivedAt: typeof record.internalDate === "string" ? Number(record.internalDate) : null,
  };
}

export function sentOf(message: JsonValue): JsonRecord {
  const record = isRecord(message) ? message : {};
  return {
    id: stringOf(record.id),
    threadId: stringOf(record.threadId),
    labelIds: labelsOf(record),
  };
}
