import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const issueOrders = ["updated", "created"] as const;

export const issueStates = [
  "any",
  "open",
  "triage",
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
] as const;

export const cycles = ["any", "current", "next", "previous", "none"] as const;

export const archiveModes = ["archive", "trash"] as const;

export const choices = ["no", "yes"] as const;

export const clearWord = "none";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const issueUrlPattern = /\/issue\/([A-Za-z][A-Za-z0-9]*-\d+)/;

const issueIdentifierPattern = /(?:^|[^A-Za-z0-9])([A-Za-z][A-Za-z0-9]{0,9}-\d+)(?![A-Za-z0-9])/g;

const standardNamePattern = /^(?:utf|iso|sha|rfc|cve|covid|md|aes|rsa|tls|ssl|http|gpt)-\d+$/i;

const durationPattern = /^-?P(?=\d|T\d)[\dYMWDTHS.]+$/i;

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const writtenDatePattern = /^(\d{4}-\d{2}-\d{2})[T ]/;

const zonePattern = /(?:\d(?:Z)|GMT|UTC|[+-]\d{2}:?\d{2})$/i;

const priorities: Record<string, number> = {
  "0": 0,
  none: 0,
  nopriority: 0,
  "1": 1,
  urgent: 1,
  "2": 2,
  high: 2,
  "3": 3,
  medium: 3,
  normal: 3,
  "4": 4,
  low: 4,
};

const healths: Record<string, string> = {
  ontrack: "onTrack",
  atrisk: "atRisk",
  offtrack: "offTrack",
};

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

export function isUuid(text: string) {
  return uuidPattern.test(text);
}

export function isClearing(value: JsonValue | undefined) {
  return optionalText(value)?.toLowerCase() === clearWord;
}

// Takes an identifier, a link or any text that holds an identifier, such as a branch name.
export function issueRefOf(value: JsonValue | undefined) {
  const text = requiredText(value, "an issue");
  if (isUuid(text)) return text;
  const named = [...text.matchAll(issueIdentifierPattern)].map((match) => match[1]!);
  const found =
    issueUrlPattern.exec(text)?.[1] ??
    named.find((item) => !standardNamePattern.test(item)) ??
    named[0];
  if (!found) {
    throw new Error(
      `${text} is not an issue. Use its identifier, such as ENG-123, its link or its ID.`,
    );
  }
  return found.toUpperCase();
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function namesOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value) ? value.map(textOf) : textOf(value ?? "").split(/[\n,]/);
  return [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
}

export function priorityOf(value: JsonValue | undefined) {
  const text = optionalText(value);
  if (!text) return null;
  const name = text.toLowerCase().replace(/[\s_-]/g, "");
  if (!Object.hasOwn(priorities, name)) {
    throw new Error(`${text} is not a priority. Use Urgent, High, Medium, Low or None.`);
  }
  return priorities[name] ?? null;
}

export function healthOf(value: JsonValue | undefined) {
  const text = optionalText(value);
  if (!text) return null;
  const name = text.toLowerCase().replace(/[\s_-]/g, "");
  if (!Object.hasOwn(healths, name)) {
    throw new Error(`${text} is not a health. Use On track, At risk or Off track.`);
  }
  return healths[name] ?? null;
}

export function estimateOf(value: JsonValue | undefined) {
  const text = optionalText(value);
  if (!text) return null;
  const estimate = Number(text);
  if (!Number.isInteger(estimate) || estimate < 0 || estimate > 64) {
    throw new Error(`${text} is not an estimate. Use a whole number from 0 to 64.`);
  }
  return estimate;
}

export function dueDateOf(value: JsonValue | undefined) {
  const text = optionalText(value);
  if (!text) return null;
  if (datePattern.test(text)) return text;
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(`${text} is not a date. Use a format like 2026-12-31.`);
  }
  const written = writtenDatePattern.exec(text)?.[1];
  if (written) return written;
  // Read without a zone, a date is in the server's own time, so its parts are taken there too.
  const date = new Date(time);
  if (zonePattern.test(text)) return date.toISOString().slice(0, 10);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${String(date.getDate()).padStart(2, "0")}`;
}

// Linear reads ISO 8601 durations as times relative to now, so -P7D means a week ago.
export function timeOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  if (durationPattern.test(text)) return text.toUpperCase();
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(
      `${label} is not a date. Use a format like 2026-12-31T00:00:00Z, or a duration such as -P7D for the last seven days.`,
    );
  }
  return new Date(time).toISOString();
}

export function urlOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a link");
  try {
    return new URL(text).toString();
  } catch {
    throw new Error(`${text} is not a link. Include https:// at the start.`);
  }
}

export function jsonRecordOf(value: JsonValue | undefined, label: string): JsonRecord | null {
  if (isBlank(value)) return null;
  let parsed = value ?? null;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON.`);
    }
  }
  if (!isRecord(parsed)) throw new Error(`${label} must be a JSON object.`);
  return parsed;
}
