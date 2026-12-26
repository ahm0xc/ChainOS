import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

export const namedStyles = [
  "NORMAL_TEXT",
  "TITLE",
  "SUBTITLE",
  "HEADING_1",
  "HEADING_2",
  "HEADING_3",
  "HEADING_4",
  "HEADING_5",
  "HEADING_6",
] as const;

export const placeholderStyles = ["curly", "single", "square", "angle", "exact"] as const;

export type PlaceholderStyle = (typeof placeholderStyles)[number];

export type Replacement = { name: string; find: string; replace: string };

const idPattern = /^[\w-]+$/;
const tabIdPattern = /^t\.[\w.-]+$/;
const documentUrlPattern = /\/document\/(?:u\/\d+\/)?d\/([\w-]+)/;

const wrappers: Record<PlaceholderStyle, (name: string) => string> = {
  curly: (name) => `{{${name}}}`,
  single: (name) => `{${name}}`,
  square: (name) => `[${name}]`,
  angle: (name) => `<<${name}>>`,
  exact: (name) => name,
};

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function isEmpty(value: JsonValue | undefined) {
  return value === undefined || value === null || value === "";
}

export function textIn(value: JsonValue | undefined) {
  return value === undefined ? "" : textOf(value).trim();
}

export function documentRefOf(value: JsonValue, label = "a document") {
  const text = textIn(value);
  if (!text) throw new Error(`Enter ${label}.`);
  if (!/^https?:\/\//i.test(text)) {
    if (!idPattern.test(text)) {
      throw new Error(`${text} is not a document ID. Use the ID or the link of the document.`);
    }
    return { id: text, tabId: null };
  }
  const id = documentUrlPattern.exec(text)?.[1];
  if (!id) throw new Error(`${text} is not a link to a Google Doc.`);
  return { id, tabId: /[?&#]tab=(t\.[\w.-]+)/.exec(text)?.[1] ?? null };
}

export function isTabId(text: string) {
  return tabIdPattern.test(text);
}

export function wholeNumberOf(
  value: JsonValue,
  label: string,
  {
    fallback,
    min = 1,
    max = Number.MAX_SAFE_INTEGER,
  }: { fallback?: number; min?: number; max?: number },
) {
  const text = textIn(value);
  if (!text && fallback !== undefined) return fallback;
  const number = Number(text);
  if (!text || !Number.isInteger(number) || number < min || number > max) {
    throw new Error(
      max === Number.MAX_SAFE_INTEGER
        ? `${label} must be a whole number of at least ${min}.`
        : `${label} must be a whole number from ${min} to ${max}.`,
    );
  }
  return number;
}

export function pointsOf(value: JsonValue, label: string) {
  const text = textIn(value);
  if (!text) return null;
  const number = Number(text);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${label} must be a number of points above 0.`);
  }
  return number;
}

export function imageUrlOf(value: JsonValue) {
  const text = textIn(value);
  if (!text) throw new Error("Enter the link of the image.");
  if (!/^https?:\/\/\S+$/i.test(text)) {
    throw new Error(`${text} is not a link. The image has to be at a public http or https link.`);
  }
  return text;
}

function parsedOf(value: JsonValue, label: string): JsonValue {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${label} is not valid JSON.`);
  }
}

export function requestsOf(value: JsonValue): JsonRecord[] {
  const parsed = parsedOf(value, "Requests");
  const list = isRecord(parsed) && Array.isArray(parsed.requests) ? parsed.requests : parsed;
  const requests = Array.isArray(list) ? list : isRecord(list) ? [list] : [];
  if (requests.length === 0 || !requests.every(isRecord)) {
    throw new Error(
      'Requests must be a list of Google Docs requests, such as [{ "insertPageBreak": { "endOfSegmentLocation": {} } }].',
    );
  }
  return requests.filter(isRecord);
}

export function replacementsOf(
  config: {
    mapping: string;
    placeholders: { key: JsonValue; value: JsonValue }[];
    data: JsonValue;
  },
  style: PlaceholderStyle,
): Replacement[] {
  const pairs =
    config.mapping === "json" ? pairsOfData(config.data) : pairsOfList(config.placeholders);
  const seen = new Set<string>();
  return pairs.flatMap(([key, value]) => {
    const name = key.trim();
    if (!name || seen.has(name)) return [];
    seen.add(name);
    return [{ name, find: wrappers[style](name), replace: textOf(value) }];
  });
}

function pairsOfList(placeholders: { key: JsonValue; value: JsonValue }[]): [string, JsonValue][] {
  return placeholders.map((pair) => [textOf(pair.key), pair.value]);
}

function pairsOfData(data: JsonValue): [string, JsonValue][] {
  if (isBlank(data)) return [];
  const parsed = parsedOf(data, "The placeholder data");
  if (!isRecord(parsed)) {
    throw new Error(
      'The placeholder data must be an object, such as { "name": "Ada", "date": "2026-01-31" }.',
    );
  }
  return Object.entries(parsed);
}

export function nameQueryOf(text: string) {
  return text.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}
