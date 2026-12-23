import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { FieldSpec } from "../contract.ts";
import { isRecord } from "./api.ts";
import type { JsonRecord } from "./api.ts";

type NumberRule = { label: string; min: number; max: number; integer?: boolean };

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function requireText(value: JsonValue | undefined, message: string) {
  const text = textOf(value ?? "").trim();
  if (!text) throw new Error(message);
  return text;
}

export function optionalTextOf(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

function normalUrlOf(url: string) {
  if (/\s/.test(url)) throw new Error(`${url} is not a valid URL.`);
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`;
}

export function urlOf(value: JsonValue | undefined) {
  return normalUrlOf(requireText(value, "Enter a URL."));
}

export function idOf(value: JsonValue | undefined, label: string) {
  const id = textOf(value ?? "").trim();
  if (!id) throw new Error(`Enter a ${label}.`);
  return id;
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

function partsOf(value: JsonValue | undefined, separator: RegExp) {
  const parts = Array.isArray(value) ? value.map((item) => textOf(item)) : textOf(value ?? "");
  const list = typeof parts === "string" ? parts.split(separator) : parts;
  return list.map((part) => part.trim()).filter((part) => part !== "");
}

export function listOptionOf(value: JsonValue | undefined) {
  return partsOf(value, /[,\n]/);
}

export function linesOf(value: JsonValue | undefined) {
  return partsOf(value, /\n/);
}

export function urlListOf(value: JsonValue | undefined, max: number) {
  const urls = [...new Set(partsOf(value, /\n|,\s+/).map(normalUrlOf))];
  if (urls.length === 0) throw new Error("Enter at least one URL.");
  if (urls.length > max) throw new Error(`Enter at most ${max} URLs.`);
  return urls;
}

export function countryOf(value: JsonValue | undefined) {
  const country = optionalTextOf(value)?.toUpperCase() ?? null;
  if (country && !/^[A-Z]{2}$/.test(country)) {
    throw new Error(`${country} is not a country code. Use two letters such as US or DE.`);
  }
  return country;
}

export function dateOf(value: JsonValue | undefined, label: string) {
  const text = optionalTextOf(value);
  if (!text) return null;
  const date = /^\d{4}-\d{2}-\d{2}/.test(text) ? new Date(text) : null;
  if (!date || Number.isNaN(date.getTime())) {
    throw new Error(`${label} must be a date such as 2026-01-31, or an ISO date and time.`);
  }
  return date.toISOString();
}

export function schemaOf(value: JsonValue | undefined, label = "schema"): JsonRecord | null {
  if (isBlank(value)) return null;
  let parsed = value ?? null;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error(
        `The ${label} is not valid JSON. Check for a missing quote, comma or bracket.`,
      );
    }
  }
  if (!isRecord(parsed)) {
    throw new Error(`The ${label} must be a JSON Schema object such as { "type": "object" }.`);
  }
  return parsed;
}

export function objectSchemaOf(value: JsonValue | undefined): JsonRecord | null {
  const schema = schemaOf(value);
  if (!schema) return null;
  if (schema.type !== undefined && schema.type !== "object") {
    throw new Error(
      `The schema must describe an object, so its "type" must be "object" or left out, not ${JSON.stringify(schema.type)}.`,
    );
  }
  return { ...schema, type: "object" };
}

export const readModes = ["highlights", "text", "summary", "none"] as const;

export const answerModes = ["none", "text", "data"] as const;

export const missingSchema = "Enter a schema for the data, or choose A short text.";

export const readField: FieldSpec = {
  kind: "select",
  name: "contents",
  label: "Read each result",
  help: "What to get back from each page. Summaries cost a little extra.",
  options: [
    { value: "highlights", label: "The passages that match best" },
    { value: "text", label: "The full text" },
    { value: "summary", label: "A summary" },
    { value: "none", label: "Nothing, only the title and link" },
  ],
};

export const summaryQueryField: FieldSpec = {
  kind: "text",
  name: "summaryQuery",
  label: "Summary question",
  placeholder: "What does this company sell?",
  help: "Optional. What the summary should focus on.",
  showWhen: { field: "contents", equals: ["summary"] },
};

export const answerOptions = [
  { value: "text", label: "A short text" },
  { value: "data", label: "Data that fits a schema" },
];

export function contentsOf(
  mode: (typeof readModes)[number],
  maxCharacters: number | null,
  summaryQuery: JsonValue | undefined,
): JsonRecord {
  if (mode === "none") return { text: false, highlights: false };
  if (mode === "summary") {
    const query = optionalTextOf(summaryQuery);
    return { summary: query ? { query } : {} };
  }
  return { [mode]: maxCharacters !== null ? { maxCharacters } : true };
}

export function answerSchemaOf(
  mode: (typeof answerModes)[number],
  value: JsonValue | undefined,
): JsonRecord | null {
  if (mode === "none") return null;
  if (mode === "text") return { type: "text" };
  const schema = objectSchemaOf(value);
  if (!schema) throw new Error(missingSchema);
  return schema;
}

export function recordsOf(value: JsonValue | undefined, label: string): JsonRecord[] | null {
  if (isBlank(value)) return null;
  let parsed = value ?? null;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON. Check for a missing quote, comma or bracket.`);
    }
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length === 0) return null;
  if (!list.every(isRecord)) {
    throw new Error(`${label} must be a JSON list of objects, such as [{ "company": "Acme" }].`);
  }
  return list;
}
