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
  charset: string | null;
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
  const contentType = headersOf(part).get("content-type") ?? "";
  return {
    mimeType: typeof part.mimeType === "string" ? part.mimeType : "",
    filename: typeof part.filename === "string" ? part.filename : "",
    data: typeof body.data === "string" ? body.data : null,
    attachmentId: typeof body.attachmentId === "string" ? body.attachmentId : null,
    size: typeof body.size === "number" ? body.size : 0,
    charset: /;\s*charset\s*=\s*"?([^";\s]+)/i.exec(contentType)?.[1] ?? null,
    parts: Array.isArray(part.parts) ? part.parts.map(partOf) : [],
  };
}

function isUtf8(bytes: Uint8Array) {
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

// Gmail can hand over a body already converted to UTF-8 while the part still declares its original
// charset, so the declared one is only used when the bytes are evidently not UTF-8.
function decodeBody(data: string, charset: string | null) {
  const bytes = Buffer.from(data, "base64url");
  const isEscaped =
    /^(iso-2022|utf-16)/i.test(charset ?? "") && (bytes.includes(0x1b) || bytes.includes(0));
  if (!charset || (!isEscaped && isUtf8(bytes))) return bytes.toString("utf8");
  try {
    return new TextDecoder(charset as ConstructorParameters<typeof TextDecoder>[0]).decode(bytes);
  } catch {
    return bytes.toString("utf8");
  }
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
    found.text.push(decodeBody(part.data, part.charset));
  } else if (part.data !== null && part.mimeType === "text/html") {
    found.html.push(decodeBody(part.data, part.charset));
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

export function receivedAtOf(message: JsonValue) {
  const value = isRecord(message) ? message.internalDate : null;
  const time = typeof value === "string" ? Number(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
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
    receivedAt: receivedAtOf(message),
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
