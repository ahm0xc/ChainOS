import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

export const questionTypes = [
  "short_text",
  "paragraph",
  "radio",
  "checkbox",
  "dropdown",
  "scale",
  "rating",
  "date",
  "time",
  "radio_grid",
  "checkbox_grid",
] as const;

export type QuestionType = (typeof questionTypes)[number];

export const ratingIcons = ["STAR", "HEART", "THUMB_UP"] as const;

export const itemTypes = ["text", "page_break", "image", "video"] as const;

export const emailCollectionTypes = [
  "keep",
  "DO_NOT_COLLECT",
  "VERIFIED",
  "RESPONDER_INPUT",
] as const;

export const quizChoices = ["keep", "yes", "no"] as const;

export const descriptionModes = ["keep", "set", "clear"] as const;

export const watchEventTypes = ["RESPONSES", "SCHEMA"] as const;

export const triggerEventTypes = ["RESPONSES", "SCHEMA", "ANY"] as const;

const responderUrlPattern = /docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/e\//i;
const formUrlPattern = /docs\.google\.com\/forms\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]+)/i;
const idPattern = /^[A-Za-z0-9_-]+$/;
const watchIdPattern = /^[a-z0-9][a-z0-9-]{2,61}[a-z0-9]$/;
const topicPattern = /^projects\/[A-Za-z0-9._-]+\/topics\/[A-Za-z0-9._~%-]+$/;
const timestampPattern =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?\s*(Z|[+-]\d{2}:?\d{2})?)?$/i;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function listOf(value: JsonValue | undefined) {
  return Array.isArray(value) ? value : [];
}

export function requiredText(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

export function formIdOf(value: JsonValue) {
  const text = textOf(value).trim();
  if (!text) throw new Error("Enter a form ID or link.");
  if (responderUrlPattern.test(text)) {
    throw new Error(
      "That is a responder link (/forms/d/e/...). Open the form in the editor and copy the link or ID from /forms/d/<formId>/edit instead.",
    );
  }
  const urlMatch = formUrlPattern.exec(text);
  const id = urlMatch?.[1] ?? text;
  if (!idPattern.test(id)) {
    throw new Error(
      `${text} is not a Google Form ID or link. Copy it from docs.google.com/forms/d/<formId>/edit.`,
    );
  }
  return id;
}

export function idOf(value: JsonValue, label: string) {
  const id = textOf(value).trim();
  if (!id) throw new Error(`Enter ${label}.`);
  if (!idPattern.test(id)) {
    throw new Error(`${id} is not a valid ${label}.`);
  }
  return id;
}

export function customWatchIdOf(value: JsonValue) {
  const id = textOf(value).trim();
  if (!id) return undefined;
  if (!watchIdPattern.test(id)) {
    throw new Error(
      "Watch ID must be 4 to 63 characters using lowercase letters, numbers, and hyphens, starting and ending with a letter or number.",
    );
  }
  return id;
}

export function topicNameOf(value: JsonValue) {
  const topic = textOf(value).trim();
  if (!topic) throw new Error("Enter a Pub/Sub topic name.");
  if (!topicPattern.test(topic)) {
    throw new Error(
      `${topic} is not a Pub/Sub topic name. Use projects/<project-id>/topics/<topic-name>.`,
    );
  }
  return topic;
}

export function wholeNumberOf(
  value: JsonValue,
  label: string,
  bounds: { min: number; max: number; fallback?: number },
) {
  const text = textOf(value).trim();
  if (!text && bounds.fallback !== undefined) return bounds.fallback;
  const parsed = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < bounds.min || parsed > bounds.max) {
    throw new Error(`${label} must be a whole number from ${bounds.min} to ${bounds.max}.`);
  }
  return parsed;
}

function timestampOf(text: string) {
  const match = timestampPattern.exec(text);
  if (!match) return Number.NaN;
  const [, year, month, day, hour = "00", minute = "00", second = "00", zone = "Z"] = match;
  const date = `${year}-${month}-${day}`;
  const midnight = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(midnight.getTime()) || !midnight.toISOString().startsWith(date)) {
    return Number.NaN;
  }
  const offset = zone.toUpperCase().replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
  return Date.parse(`${date}T${hour}:${minute}:${second}${offset}`);
}

export function rfc3339Of(value: JsonValue, label: string) {
  const text = textOf(value).trim();
  if (!text) return undefined;
  const parsed = timestampOf(text);
  if (Number.isNaN(parsed)) {
    throw new Error(
      `${label} must be a date or time such as 2026-01-15T09:30:00Z. Without a time zone it is read as UTC.`,
    );
  }
  return new Date(parsed).toISOString();
}

export function optionValuesOf(value: JsonValue, label = "option") {
  let values: string[];
  if (Array.isArray(value)) {
    values = value.map((item) => textOf(item).trim()).filter(Boolean);
  } else {
    const raw = textOf(value).trim();
    if (!raw) values = [];
    else if (raw.startsWith("[")) {
      let parsed: JsonValue;
      try {
        parsed = JSON.parse(raw) as JsonValue;
      } catch {
        throw new Error(
          `The ${label} list is not valid JSON. Check for a missing quote or bracket.`,
        );
      }
      if (!Array.isArray(parsed))
        throw new Error(`The ${label} list JSON must be a list of strings.`);
      values = parsed.map((item) => textOf(item).trim()).filter(Boolean);
    } else {
      values = raw
        .split(/\n/)
        .map((line) => line.trim())
        .filter(Boolean);
    }
  }
  const unique = [...new Set(values)];
  if (unique.length === 0) throw new Error(`Add at least one ${label}.`);
  return unique;
}

export function jsonListOf(value: JsonValue, label: string): JsonRecord[] {
  let parsed = value;
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) throw new Error(`Enter ${label}.`);
    try {
      parsed = JSON.parse(text) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON. Check for a missing quote, comma or bracket.`);
    }
  }
  if (!Array.isArray(parsed) || !parsed.every(isRecord)) {
    throw new Error(`${label} must be a JSON list of request objects.`);
  }
  if (parsed.length === 0) throw new Error(`${label} must contain at least one request.`);
  return parsed;
}
