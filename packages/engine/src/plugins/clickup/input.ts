import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { idTextOf, isRecord, listOf, maxListResults, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type LocationKind = "space" | "folder" | "list";

export type TaskRef = { id: string; isCustom: boolean; workspaceId: string | null };

export type DateInput = { time: number; hasTime: boolean };

export const priorities = ["urgent", "high", "normal", "low"] as const;

export type Priority = (typeof priorities)[number];

const priorityNumbers: Record<Priority, number> = { urgent: 1, high: 2, normal: 3, low: 4 };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

const customTaskIdPattern = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

const taskIdPattern = /^[A-Za-z0-9]+$/;

const clearWords = /^(none|clear|remove|no date|no priority)$/i;

const linkPatterns: Record<LocationKind, RegExp[]> = {
  space: [/\/s\/(\d+)/],
  folder: [/\/f\/(\d+)/],
  list: [/\/li\/(\d+)/, /\/l\/\d+-(\d+)-\d+/],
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
  return clearWords.test(optionalText(value) ?? "");
}

function isLink(text: string) {
  return /^(https?:\/\/)?([a-z0-9-]+\.)?clickup\.com\//i.test(text);
}

export function workspaceIdOfLink(text: string) {
  if (!isLink(text)) return null;
  return /clickup\.com\/(?:t\/)?(\d+)\//i.exec(text)?.[1] ?? null;
}

// A link holds the ID after /s/ for a space, /f/ for a folder and /li/ for a list, as in
// app.clickup.com/9012345/v/li/901234567. A list view link holds it as /l/6-901234567-1.
export function locationIdOf(value: JsonValue | undefined, kind: LocationKind) {
  const text = requiredText(value, `a ${kind} ID or link`);
  if (/^\d+$/.test(text)) return text;
  if (isLink(text)) {
    for (const pattern of linkPatterns[kind]) {
      const found = pattern.exec(text)?.[1];
      if (found) return found;
    }
  }
  throw new Error(`${text} is not a ClickUp ${kind}. Paste its link, or its ID such as 901234567.`);
}

// A task link ends in the task ID, as in app.clickup.com/t/86a1b2c3d. With custom task IDs the
// link is app.clickup.com/t/9012345/DEV-42, and ClickUp needs the Workspace to look the task up.
export function taskRefOf(value: JsonValue | undefined): TaskRef {
  const text = requiredText(value, "a task ID or link");
  const linked = isLink(text) ? /\/t\/(?:(\d+)\/)?([A-Za-z0-9-]+)/.exec(text) : null;
  const id = linked ? linked[2]! : text.replace(/^#/, "");
  const isCustom = customTaskIdPattern.test(id);
  if (isLink(text) ? !linked : !isCustom && !taskIdPattern.test(id)) {
    throw new Error(
      `${text} is not a ClickUp task. Paste its link, or its ID such as 86a1b2c3d or DEV-42.`,
    );
  }
  return {
    id: isCustom ? id.toUpperCase() : id,
    isCustom,
    workspaceId: linked?.[1] ?? workspaceIdOfLink(text),
  };
}

export function commentIdOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a comment ID");
  const id = /[?&]comment=(\d+)/.exec(text)?.[1] ?? text;
  if (!/^\d+$/.test(id)) {
    throw new Error(`${text} is not a comment ID. Use the number List Comments shows as id.`);
  }
  return id;
}

export function namesOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,]/);
  return [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function priorityNumberOf(priority: Priority) {
  return priorityNumbers[priority];
}

// A plain date is a day without a time. A time needs a zone, and a number is taken as Unix
// seconds or milliseconds, which is how ClickUp itself writes dates.
export function dateOf(value: JsonValue | undefined, label: string): DateInput | null {
  if (isBlank(value)) return null;
  if (typeof value === "number")
    return { time: value < 1e11 ? value * 1000 : value, hasTime: true };
  const text = textOf(value ?? "").trim();
  if (/^\d{10}$/.test(text)) return { time: Number(text) * 1000, hasTime: true };
  if (/^\d{13}$/.test(text)) return { time: Number(text), hasTime: true };
  const time = Date.parse(text.replace(" ", "T"));
  if (Number.isNaN(time)) {
    throw new Error(
      `${label} is not a date. Use a format like 2026-12-31 or 2026-12-31T09:00:00Z.`,
    );
  }
  return { time, hasTime: !datePattern.test(text) };
}

export function timeOf(value: JsonValue | undefined, label: string) {
  const date = dateOf(value, label);
  return date ? String(date.time) : null;
}

export function dateChangeOf(
  value: JsonValue | undefined,
  field: "due_date" | "start_date",
  label: string,
  canClear: boolean,
): JsonRecord {
  if (isBlank(value)) return {};
  if (canClear && isClearing(value)) return { [field]: null };
  const date = dateOf(value, label);
  return date ? { [field]: date.time, [`${field}_time`]: date.hasTime } : {};
}

export function estimateOf(value: JsonValue | undefined, canClear: boolean): JsonRecord {
  if (isBlank(value)) return {};
  if (canClear && isClearing(value)) return { time_estimate: null };
  const minutes = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isFinite(minutes) || minutes < 0) {
    throw new Error("Time estimate must be a number of minutes, such as 90.");
  }
  return { time_estimate: Math.round(minutes * 60_000) };
}

export function jsonOf(value: JsonValue | undefined, label: string): JsonValue {
  if (typeof value !== "string") return value ?? null;
  const text = value.trim();
  if (!/^[[{"]/.test(text) && !/^(-?\d+(\.\d+)?|true|false|null)$/.test(text)) return text;
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    if (/^[[{]/.test(text)) throw new Error(`${label} is not valid JSON.`);
    return text;
  }
}

function numberValueOf(value: JsonValue, name: string) {
  const number = typeof value === "number" ? value : Number(textOf(value).trim());
  if (!Number.isFinite(number) || textOf(value).trim() === "") {
    throw new Error(`The field ${name} takes a number.`);
  }
  return number;
}

function booleanValueOf(value: JsonValue, name: string) {
  if (typeof value === "boolean") return value;
  const text = textOf(value).trim().toLowerCase();
  if (["true", "yes", "1", "on"].includes(text)) return true;
  if (["false", "no", "0", "off"].includes(text)) return false;
  throw new Error(`The field ${name} takes true or false.`);
}

function optionIdOf(field: JsonRecord, value: JsonValue, name: string, key: "name" | "label") {
  if (typeof value === "number") return value;
  const text = textOf(value).trim();
  if (isUuid(text)) return text;
  const options = listOf(recordOf(field.type_config).options).filter(isRecord);
  const wanted = text.toLowerCase();
  const found = options.find((option) => stringOf(option[key])?.trim().toLowerCase() === wanted);
  const id = found ? stringOf(found.id) : null;
  if (!id) {
    const known = options.map((option) => stringOf(option[key])).filter(Boolean);
    throw new Error(
      `The field ${name} has no option called ${text}.${known.length > 0 ? ` Its options are ${known.join(", ")}.` : ""}`,
    );
  }
  return id;
}

function idsOf(value: JsonValue, asNumbers: boolean, name: string): JsonValue[] {
  return namesOf(value).map((item) => {
    if (!asNumbers) return item;
    if (!/^\d+$/.test(item)) throw new Error(`The field ${name} takes user IDs, such as 183.`);
    return Number(item);
  });
}

function changeOf(value: JsonValue, asNumbers: boolean, name: string): JsonValue {
  if (isRecord(value) && ("add" in value || "rem" in value)) {
    return {
      add: idsOf(value.add ?? [], asNumbers, name),
      rem: idsOf(value.rem ?? [], asNumbers, name),
    };
  }
  return { add: idsOf(value, asNumbers, name), rem: [] };
}

// Turns what a person would type into what ClickUp stores for each type of custom field: the
// name of a dropdown option becomes its ID, a date its milliseconds, and so on.
export function fieldValueOf(field: JsonRecord, raw: JsonValue): JsonRecord {
  const name = stringOf(field.name) ?? idTextOf(field.id) ?? "";
  const type = stringOf(field.type);
  const value = jsonOf(raw, `The value of ${name}`);
  if (value === null) return { value: null };
  if (type === "drop_down") return { value: optionIdOf(field, value, name, "name") };
  if (type === "labels") {
    return { value: namesOf(value).map((item) => optionIdOf(field, item, name, "label")) };
  }
  if (type === "date") {
    const date = dateOf(value, `The value of ${name}`);
    if (!date) return { value: null };
    return { value: date.time, ...(date.hasTime ? { value_options: { time: true } } : {}) };
  }
  if (type === "number" || type === "currency" || type === "emoji") {
    return { value: numberValueOf(value, name) };
  }
  if (type === "checkbox") return { value: booleanValueOf(value, name) };
  if (type === "manual_progress") {
    return { value: isRecord(value) ? value : { current: numberValueOf(value, name) } };
  }
  if (type === "users") return { value: changeOf(value, true, name) };
  if (type === "tasks") return { value: changeOf(value, false, name) };
  if (isRecord(value) || Array.isArray(value)) return { value };
  return { value: textOf(value) };
}

export function fieldNamed(fields: JsonValue[], reference: string, where: string) {
  const records = fields.filter(isRecord);
  const byId = records.find((field) => field.id === reference);
  if (byId) return byId;
  const wanted = reference.toLowerCase();
  const named = records.filter((field) => stringOf(field.name)?.trim().toLowerCase() === wanted);
  if (named.length === 1) return named[0]!;
  if (named.length > 1) {
    throw new Error(
      `More than one custom field is called ${reference}. Use the ID of the one you mean, which List Custom Fields shows.`,
    );
  }
  throw new Error(
    `${where} has no custom field called ${reference}. Use the field's name or its ID, which List Custom Fields shows.`,
  );
}
