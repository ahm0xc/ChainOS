import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { PluginFiles } from "../contract.ts";
import { isFileValue } from "../files.ts";
import type { FileValue } from "../files.ts";
import { isRecord } from "./api.ts";

type ContentPart = {
  type: "image_url" | "file";
  [key: string]: JsonValue;
};

type NumberRule = { label: string; min: number; max: number; integer?: boolean };

const requestOverheadBytes = 64 * 1024;
const maxAttachments = 50;
const urlPattern = /^(https?:\/\/|data:)/i;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function modelOf(value: JsonValue | undefined, label = "model") {
  const model = textOf(value ?? "").trim();
  if (!model) throw new Error(`Enter a ${label}, such as openai/gpt-5.`);
  if (!model.includes("/") || /\s/.test(model)) {
    throw new Error(
      `${model} is not an OpenRouter model. A model looks like openai/gpt-5, with the provider first.`,
    );
  }
  return model;
}

export function modelListOf(value: JsonValue | undefined) {
  if (isBlank(value)) return [];
  const items = Array.isArray(value) ? value : textOf(value ?? "").split(/[\n,]/);
  return items.map((item) => modelOf(item, "fallback model"));
}

export function numberOptionOf(value: JsonValue | undefined, rule: NumberRule) {
  if (isBlank(value)) return null;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  const valid =
    Number.isFinite(number) &&
    number >= rule.min &&
    number <= rule.max &&
    (!rule.integer || Number.isInteger(number));
  if (!valid) {
    const kind = rule.integer ? "a whole number" : "a number";
    throw new Error(`${rule.label} must be ${kind} from ${rule.min} to ${rule.max}.`);
  }
  return number;
}

export function jsonOf(value: JsonValue | undefined, label: string): JsonValue {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(`${label} is not valid JSON. Check for a missing quote, comma or bracket.`);
  }
}

function listOf(value: JsonValue | undefined): JsonValue[] {
  if (isBlank(value)) return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [value ?? null];
  const text = value.trim();
  if (text.startsWith("[") || text.startsWith("{")) {
    const parsed = jsonOf(text, "The attachments");
    return Array.isArray(parsed) ? parsed : [parsed];
  }
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

function partOfFile(file: FileValue, bytes: Uint8Array, imagesOnly: boolean): ContentPart {
  const type = file.mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  const dataUrl = `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
  if (type.startsWith("image/")) return { type: "image_url", image_url: { url: dataUrl } };
  if (type === "application/pdf" && !imagesOnly) {
    return { type: "file", file: { filename: file.name || "document.pdf", file_data: dataUrl } };
  }
  const allowed = imagesOnly ? "images" : "images and PDFs";
  throw new Error(
    `${file.name || "A file"} is ${type || "an unknown type"}. Only ${allowed} can be sent.`,
  );
}

function partOfUrl(url: string, imagesOnly: boolean): ContentPart {
  if (!urlPattern.test(url)) {
    throw new Error(`${url} is not a file or a link. Links start with https://.`);
  }
  const isPdf = /^https?:\/\/[^?#]+\.pdf(?:[?#]|$)/i.test(url);
  if (isPdf && !imagesOnly) {
    return { type: "file", file: { filename: "document.pdf", file_data: url } };
  }
  return { type: "image_url", image_url: { url } };
}

function encodedBytesOf(size: number) {
  return Math.ceil(size / 3) * 4;
}

export async function attachmentsOf(
  value: JsonValue | undefined,
  limits: EngineLimits,
  files: PluginFiles,
  imagesOnly = false,
): Promise<ContentPart[]> {
  const items = listOf(value);
  if (items.length > maxAttachments) {
    throw new Error(
      `A node can send at most ${maxAttachments} attachments, and this has ${items.length}.`,
    );
  }
  const assertFits = (bytes: number) => {
    if (bytes <= limits.maxHttpRequestBytes) return;
    const megabytes = Math.floor(limits.maxHttpRequestBytes / 1024 / 1024);
    throw new Error(
      `The attached files are larger than ${megabytes} MB once encoded, which is the most a node can send. Attach smaller files or pass links instead.`,
    );
  };
  assertFits(
    items.reduce<number>(
      (total, item) => total + (isFileValue(item) ? encodedBytesOf(item.size) : 0),
      requestOverheadBytes,
    ),
  );
  let sent = requestOverheadBytes;
  const count = (bytes: number) => {
    sent += bytes;
    assertFits(sent);
  };
  const linkPart = (url: string) => {
    count(url.length);
    return partOfUrl(url, imagesOnly);
  };
  const parts: ContentPart[] = [];
  for (const item of items) {
    if (isFileValue(item)) {
      const content = await files.bytes(item, limits.maxHttpRequestBytes);
      count(encodedBytesOf(content.byteLength));
      parts.push(partOfFile(item, content, imagesOnly));
    } else if (typeof item === "string") {
      parts.push(linkPart(item.trim()));
    } else if (isRecord(item) && typeof item.url === "string") {
      parts.push(linkPart(item.url.trim()));
    } else {
      throw new Error("An attachment must be a file from another node or a link to one.");
    }
  }
  return parts;
}
