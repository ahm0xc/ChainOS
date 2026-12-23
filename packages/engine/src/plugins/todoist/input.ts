import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type IdKind = "task" | "project" | "section";

export const priorities = ["1", "2", "3", "4"] as const;

export const durationUnits = ["minute", "day"] as const;

const idPattern = /^[A-Za-z0-9_]+$/;

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const zonedTimePattern =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})$/i;

const clearWords = /^(none|no date|no deadline|clear|remove)$/i;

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

function urlOf(text: string) {
  if (!/^(https?:\/\/|([a-z0-9-]+\.)?todoist\.com\/)/i.test(text)) return null;
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

// A Todoist link ends in the ID, after the name when there is one, as in
// app.todoist.com/app/task/buy-milk-6XR4GqQQCW6Gv9h4. Older links carry it in ?id=.
export function linkedIdOf(text: string) {
  const url = urlOf(text);
  if (!url) return null;
  const last = url.pathname.split("/").filter(Boolean).pop() ?? "";
  return url.searchParams.get("id") ?? last.split("-").pop() ?? null;
}

// New Todoist IDs are 16 letters and digits in mixed case, and old ones are numbers. Anything
// else in a project or section field is taken as a name.
export function looksLikeId(text: string) {
  if (/^\d{5,}$/.test(text)) return true;
  return (
    /^[A-Za-z0-9]{16}$/.test(text) && /\d/.test(text) && /[a-z]/.test(text) && /[A-Z]/.test(text)
  );
}

export function idOf(value: JsonValue | undefined, kind: IdKind | "comment") {
  const text = requiredText(value, `a ${kind} ID or link`);
  const id = linkedIdOf(text) ?? text;
  if (!idPattern.test(id)) {
    throw new Error(
      `${text} is not a Todoist ${kind}. Paste its link, or its ID such as 6XR4GqQQCW6Gv9h4.`,
    );
  }
  return id;
}

export function labelsOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,]/);
  return [...new Set(parts.map((part) => part.trim().replace(/^@/, "")).filter(Boolean))];
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

// Todoist stores priority 1 in the apps as 4 in the API, and priority 4 as 1.
export function apiPriorityOf(priority: (typeof priorities)[number]) {
  return 5 - Number(priority);
}

export function shownPriorityOf(value: JsonValue | undefined) {
  return typeof value === "number" && value >= 1 && value <= 4 ? 5 - value : 4;
}

function withoutMillis(date: Date) {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

// A plain date becomes an all-day due date and a time with a zone an exact moment. Anything
// else, such as "tomorrow at 9" or "every monday", is left for Todoist to read.
export function dueOf(value: JsonValue | undefined, lang: JsonValue | undefined): JsonRecord {
  const text = optionalText(value);
  if (!text) return {};
  if (datePattern.test(text)) return { due_date: text };
  if (zonedTimePattern.test(text)) {
    const time = Date.parse(text.replace(" ", "T"));
    if (!Number.isNaN(time)) return { due_datetime: withoutMillis(new Date(time)) };
  }
  const language = optionalText(lang);
  return { due_string: text, ...(language ? { due_lang: language } : {}) };
}

export function deadlineOf(value: JsonValue | undefined, canClear: boolean): JsonRecord {
  const text = optionalText(value);
  if (!text) return {};
  if (canClear && clearWords.test(text)) return { deadline_date: null };
  if (!datePattern.test(text)) {
    throw new Error(`${text} is not a deadline. Use a date such as 2026-12-31.`);
  }
  return { deadline_date: text };
}

export function durationOf(
  value: JsonValue | undefined,
  unit: (typeof durationUnits)[number],
): JsonRecord {
  if (isBlank(value)) return {};
  const amount = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(amount) || amount < 1) {
    throw new Error("Duration must be a whole number above zero.");
  }
  return { duration: amount, duration_unit: unit };
}

export function assigneeOf(value: JsonValue | undefined, canClear: boolean): JsonRecord {
  const text = optionalText(value);
  if (!text) return {};
  if (canClear && clearWords.test(text)) return { assignee_id: null };
  if (!/^\d+$/.test(text)) {
    throw new Error(
      `${text} is not a user ID. Use the number Todoist gives a person, such as 2671355.`,
    );
  }
  return { assignee_id: Number(text) };
}

export function timeOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  const time = /^\d{10}$/.test(text) ? Number(text) * 1000 : Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(
      `${label} is not a date. Use a format like 2026-12-31 or 2026-12-31T09:00:00Z.`,
    );
  }
  return withoutMillis(new Date(time));
}

export function daysBefore(now: number, days: number) {
  return withoutMillis(new Date(now - days * 24 * 60 * 60 * 1000));
}

export function nowTime(now: number) {
  return withoutMillis(new Date(now));
}
