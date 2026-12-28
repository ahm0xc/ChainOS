import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const choices = ["no", "yes"] as const;

export const commentOrders = ["oldest", "newest"] as const;

export const requestMethods = ["GET", "POST", "PUT", "DELETE"] as const;

export const clearWord = "none";

const issueKeyPattern = /(?:^|[^A-Za-z0-9_])([A-Za-z][A-Za-z0-9_]*-\d+)(?![A-Za-z0-9])/;

const browseUrlPattern = /\/browse\/([A-Za-z][A-Za-z0-9_]*-\d+)/;

const selectedIssuePattern = /[?&]selectedIssue=([A-Za-z][A-Za-z0-9_]*-\d+)/;

const numberPattern = /^\d+$/;

const projectKeyPattern = /^[A-Za-z][A-Za-z0-9_]*$/;

const accountIdPattern = /^(?:(?=[0-9a-z]*\d)[0-9a-z]{24}|[0-9a-z]+:[0-9a-f-]{20,})$/i;

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const writtenDatePattern = /^(\d{4}-\d{2}-\d{2})[T ]/;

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

export function isClearing(value: JsonValue | undefined) {
  return optionalText(value)?.toLowerCase() === clearWord;
}

export function isNumeric(text: string) {
  return numberPattern.test(text);
}

export function isAccountId(text: string) {
  return accountIdPattern.test(text);
}

// Takes a key, a numeric ID, a link or any text that holds a key, such as a branch name.
export function issueRefOf(value: JsonValue | undefined) {
  const text = requiredText(value, "an issue");
  if (isNumeric(text)) return text;
  const found =
    browseUrlPattern.exec(text)?.[1] ??
    selectedIssuePattern.exec(text)?.[1] ??
    issueKeyPattern.exec(text)?.[1];
  if (!found) {
    throw new Error(`${text} is not an issue. Use its key, such as ENG-123, its link or its ID.`);
  }
  return found.toUpperCase();
}

export function projectRefOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a project");
  if (isNumeric(text)) return text;
  if (!projectKeyPattern.test(text)) {
    throw new Error(`${text} is not a project. Use its key, such as ENG, or its ID.`);
  }
  return text.toUpperCase();
}

// Jira takes most things either by ID or by name.
export function namedOf(text: string): JsonRecord {
  return isNumeric(text) ? { id: text } : { name: text };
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

export function labelsOf(value: JsonValue | undefined) {
  const labels = namesOf(value);
  const spaced = labels.find((label) => /\s/.test(label));
  if (spaced) throw new Error(`${spaced} is not a label. A Jira label cannot contain spaces.`);
  return labels;
}

export function dueDateOf(value: JsonValue | undefined) {
  const text = optionalText(value);
  if (!text) return null;
  if (datePattern.test(text)) return text;
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(`${text} is not a date. Use a format like 2026-12-31.`);
  }
  return writtenDatePattern.exec(text)?.[1] ?? new Date(time).toISOString().slice(0, 10);
}

export function jqlTextOf(text: string) {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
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

export function jsonValueOf(value: JsonValue | undefined, label: string): JsonValue | undefined {
  if (isBlank(value)) return undefined;
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(`${label} is not valid JSON.`);
  }
}

export function queryOf(value: JsonValue | undefined, label: string) {
  const record = jsonRecordOf(value, label) ?? {};
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, textOf(item)]));
}

export function apiPathOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a path");
  const path = text.replace(/^https?:\/\/[^/]+/i, "");
  if (!path.startsWith("/rest/") || path.includes("..")) {
    throw new Error(
      `${text} is not a Jira API path. Start it with /rest/, such as /rest/api/3/myself.`,
    );
  }
  return path;
}
