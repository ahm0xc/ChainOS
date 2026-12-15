import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type IdKind = "page" | "block" | "database" | "data source" | "user";

const hexId = /[0-9a-f]{32}/gi;

const dashedId = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalText(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requiredText(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

function dashed(hex: string) {
  const id = hex.toLowerCase();
  return `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
}

function lastIdIn(text: string) {
  const compact = text.replace(dashedId, (match) => match.replace(/-/g, ""));
  const found = compact.match(hexId);
  return found ? found[found.length - 1]! : null;
}

function urlOf(text: string) {
  if (!/^(https?:\/\/|www\.|[a-z0-9-]+\.notion\.(so|site|com)\/)/i.test(text)) return null;
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

// Notion links put the page ID at the end of the path, a peeked page in ?p=, and a block in
// the #hash. A database link also carries a view ID in ?v=, which is not the database.
export function idOf(value: JsonValue | undefined, kind: IdKind) {
  const text = requiredText(value, `a ${kind} ID or link`);
  const url = urlOf(text);
  const found = url
    ? ((kind === "block" ? lastIdIn(url.hash) : null) ??
      lastIdIn(url.searchParams.get("p") ?? "") ??
      lastIdIn(url.pathname))
    : lastIdIn(text);
  if (!found) {
    throw new Error(
      `${text} is not a Notion ${kind}. Paste its link, or its ID such as 59833787-2cf9-4fdf-8782-e53db20768a5.`,
    );
  }
  return dashed(found);
}

export function idsOf(value: JsonValue | undefined, kind: IdKind) {
  return listOf(value).map((item) => idOf(item, kind));
}

export function listOf(value: JsonValue | undefined): string[] {
  if (value === undefined || value === null) return [];
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value).split(/[\n,]/);
  return parts.map((part) => part.trim()).filter(Boolean);
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function jsonOf(value: JsonValue | undefined, label: string): JsonValue {
  if (isBlank(value)) return null;
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(`${label} is not valid JSON.`);
  }
}

export function recordOf(value: JsonValue | undefined, label: string): JsonRecord | null {
  const parsed = jsonOf(value, label);
  if (parsed === null) return null;
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`${label} must be a JSON object.`);
  }
  return parsed;
}

export function isYes(value: JsonValue | undefined) {
  if (typeof value === "boolean") return value;
  return /^(yes|true|1|y|on|checked|x)$/i.test(textOf(value ?? "").trim());
}

export function iconOf(value: JsonValue | undefined): JsonRecord | null {
  const text = optionalText(value);
  if (!text) return null;
  return /^https?:\/\//i.test(text)
    ? { type: "external", external: { url: text } }
    : { type: "emoji", emoji: text };
}
