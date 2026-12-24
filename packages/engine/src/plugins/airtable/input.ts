import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const writeModes = ["fields", "json"] as const;

export const choices = ["no", "yes"] as const;

export const matchModes = ["exact", "ignoreCase", "contains"] as const;

export type MatchMode = (typeof matchModes)[number];

export type Pair = { key: JsonValue; value: JsonValue };

export type RecordInput = { id: string | null; fields: JsonRecord };

const maxMergeFields = 3;

const wrapperKeys = ["id", "fields", "createdTime", "modifiedAt"];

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

export function baseIdOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a base ID or link");
  const found = text.match(/app[A-Za-z0-9]{14}/)?.[0];
  if (!found) {
    throw new Error(
      `${text} is not an Airtable base. Paste its link, or its ID starting with app.`,
    );
  }
  return found;
}

function isLink(text: string) {
  return /^(https?:\/\/)?(www\.)?airtable\.com\//i.test(text);
}

export function tableOf(table: JsonValue | undefined, base: JsonValue | undefined) {
  const given = optionalText(table);
  const source = given ?? optionalText(base) ?? "";
  if (!given || isLink(given)) {
    const found = isLink(source) ? source.match(/tbl[A-Za-z0-9]{14}/)?.[0] : undefined;
    if (!found) throw new Error("Enter a table name or ID.");
    return found;
  }
  return given;
}

export function tablePathOf(table: JsonValue | undefined, base: JsonValue | undefined) {
  return `/${baseIdOf(base)}/${encodeURIComponent(tableOf(table, base))}`;
}

export function viewOf(value: JsonValue | undefined) {
  const text = optionalText(value);
  if (!text || !isLink(text)) return text;
  const found = text.match(/viw[A-Za-z0-9]{14}/)?.[0];
  if (!found) throw new Error("That link does not point to a view.");
  return found;
}

export function recordIdOf(value: JsonValue | undefined) {
  const text = requiredText(value, "a record ID");
  const found = isLink(text)
    ? text.match(/rec[A-Za-z0-9]{14}/)?.[0]
    : text.match(/^rec[A-Za-z0-9]+$/)?.[0];
  if (!found) throw new Error(`${text} is not an Airtable record ID, which starts with rec.`);
  return found;
}

function parsedList(value: JsonValue | undefined): JsonValue[] {
  if (value === undefined || value === null) return [];
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [value];
  const text = value.trim();
  if (text.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed as JsonValue[];
    } catch {
      return text.split(/[\n,]/);
    }
  }
  return text.split(/[\n,]/);
}

export function listOf(value: JsonValue | undefined) {
  return parsedList(value)
    .map((item) => textOf(item).trim())
    .filter(Boolean);
}

export function recordIdsOf(value: JsonValue | undefined) {
  const ids = parsedList(value)
    .map((item) => (isRecord(item) ? (item.id ?? "") : item))
    .filter((item) => !isBlank(item))
    .map((item) => recordIdOf(item));
  if (ids.length === 0) throw new Error("Enter at least one record ID.");
  return [...new Set(ids)];
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function sortOf(pairs: Pair[]) {
  return pairs.flatMap(({ key, value }) => {
    const field = optionalText(key);
    if (!field) return [];
    const direction = (optionalText(value) ?? "asc").toLowerCase();
    if (direction !== "asc" && direction !== "desc") {
      throw new Error(`Sort ${field} by asc or desc.`);
    }
    return [{ field, direction }];
  });
}

export function mergeFieldsOf(value: JsonValue | undefined) {
  const fields = listOf(value);
  if (fields.length < 1 || fields.length > maxMergeFields) {
    throw new Error(`Enter from 1 to ${maxMergeFields} fields to match on.`);
  }
  return fields;
}

function jsonOf(value: JsonValue | undefined): JsonValue {
  if (isBlank(value)) throw new Error("Enter the record data.");
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error("Record data is not valid JSON.");
  }
}

function recordInputOf(item: JsonValue): RecordInput {
  if (!isRecord(item)) throw new Error("Each record must be a JSON object of field values.");
  const isWrapped =
    isRecord(item.fields) && Object.keys(item).every((key) => wrapperKeys.includes(key));
  if (!isWrapped) return { id: null, fields: item };
  return { id: optionalText(item.id), fields: item.fields as JsonRecord };
}

export function recordsInput(config: {
  mapping: (typeof writeModes)[number];
  fields: Pair[];
  data: JsonValue;
}): RecordInput[] {
  if (config.mapping === "json") {
    const parsed = jsonOf(config.data);
    const records = (Array.isArray(parsed) ? parsed : [parsed]).map(recordInputOf);
    if (records.length === 0) throw new Error("The record data is an empty list.");
    return records;
  }
  const entries = config.fields.flatMap(({ key, value }) => {
    const name = optionalText(key);
    return name ? [[name, value] as const] : [];
  });
  if (entries.length === 0) throw new Error("Add at least one field.");
  return [{ id: null, fields: Object.fromEntries(entries) }];
}

export function fieldReferenceOf(name: string) {
  return `{${name.replace(/\\/g, "\\\\").replace(/\}/g, "\\}")}}`;
}

export function formulaStringOf(value: string) {
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\r/g, "\\r")
    .replace(/\t/g, "\\t");
  return `"${escaped}"`;
}

export function searchFormulaOf(field: string, value: string, match: MatchMode) {
  const text = `${fieldReferenceOf(field)}&""`;
  const wanted = formulaStringOf(value);
  if (match === "exact") return `${text}=${wanted}`;
  if (match === "ignoreCase") return `LOWER(${text})=LOWER(${wanted})`;
  return `FIND(LOWER(${wanted}),LOWER(${text}))>0`;
}

export function allOf(...formulas: (string | null)[]) {
  const given = formulas.filter((formula): formula is string => Boolean(formula));
  if (given.length < 2) return given[0] ?? null;
  return `AND(${given.join(",")})`;
}
