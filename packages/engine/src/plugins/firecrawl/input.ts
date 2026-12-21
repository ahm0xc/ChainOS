import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord } from "./api.ts";
import type { JsonRecord } from "./api.ts";

type NumberRule = { label: string; min: number; max: number; integer?: boolean };

export const pageFormats = [
  "markdown",
  "summary",
  "html",
  "rawHtml",
  "links",
  "images",
  "screenshot",
] as const;

export const searchSources = ["web", "news", "images"] as const;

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

export function urlOf(value: JsonValue | undefined) {
  const url = requireText(value, "Enter a URL.");
  if (/\s/.test(url)) throw new Error(`${url} is not a valid URL.`);
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`;
}

export function idOf(value: JsonValue | undefined, label: string) {
  const id = textOf(value ?? "").trim();
  if (!id) throw new Error(`Enter a ${label}.`);
  if (/[\s/?#]/.test(id)) throw new Error(`${id} is not a valid ${label}.`);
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

export function choicesOf<T extends string>(
  value: JsonValue | undefined,
  allowed: readonly T[],
  label: string,
) {
  const byLower = new Map(allowed.map((choice) => [choice.toLowerCase(), choice]));
  const chosen = listOptionOf(value).map((part) => {
    const choice = byLower.get(part.toLowerCase());
    if (!choice) {
      throw new Error(`${part} is not a ${label}. Use any of ${allowed.join(", ")}.`);
    }
    return choice;
  });
  return [...new Set(chosen)];
}

export function countryOf(value: JsonValue | undefined) {
  const country = optionalTextOf(value)?.toUpperCase() ?? null;
  if (country && !/^[A-Z]{2}$/.test(country)) {
    throw new Error(`${country} is not a country code. Use two letters such as US or DE.`);
  }
  return country;
}

export function schemaOf(value: JsonValue | undefined): JsonRecord | null {
  if (isBlank(value)) return null;
  let parsed = value ?? null;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error("The schema is not valid JSON. Check for a missing quote, comma or bracket.");
    }
  }
  if (!isRecord(parsed)) {
    throw new Error('The schema must be a JSON Schema object such as { "type": "object" }.');
  }
  return parsed;
}
