import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { plainTextOf, richTextOf } from "./blocks.ts";
import { idOf, isYes, listOf, optionalText } from "./input.ts";

export type PropertyPair = { key: string; value: JsonValue };

export type Schema = Record<string, { id: string; type: string; name: string }>;

export type UserLookup = (email: string) => Promise<string>;

const readOnlyTypes = new Set([
  "created_by",
  "created_time",
  "last_edited_by",
  "last_edited_time",
  "formula",
  "rollup",
  "unique_id",
  "button",
]);

export function schemaOf(properties: JsonValue | undefined): Schema {
  const schema: Schema = {};
  if (!isRecord(properties)) return schema;
  for (const [name, property] of Object.entries(properties)) {
    if (!isRecord(property)) continue;
    schema[name] = {
      id: stringOf(property.id) ?? name,
      type: stringOf(property.type) ?? "unknown",
      name: stringOf(property.name) ?? name,
    };
  }
  return schema;
}

export function titleNameOf(schema: Schema) {
  return Object.keys(schema).find((name) => schema[name]?.type === "title") ?? null;
}

export function propertyOf(schema: Schema, key: string) {
  const name = key.trim();
  if (Object.hasOwn(schema, name)) return { ...schema[name]!, name };
  const lower = name.toLowerCase();
  const found = Object.keys(schema).find(
    (item) => item.toLowerCase() === lower || schema[item]?.id === name,
  );
  return found ? { ...schema[found]!, name: found } : null;
}

export function missingProperty(schema: Schema, key: string) {
  const names = Object.keys(schema);
  return new Error(
    `The data source has no property called ${key}.${names.length > 0 ? ` Its properties are ${names.join(", ")}.` : ""}`,
  );
}

function numberValue(value: JsonValue, name: string) {
  if (typeof value === "number") return value;
  const text = optionalText(value);
  if (!text) return null;
  // A comma is read only between groups of thousands, since 1,5 is one and a half to many people.
  const isGrouped = /^-?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(text);
  const number = Number(isGrouped ? text.replace(/,/g, "") : text);
  if (!Number.isFinite(number)) throw new Error(`${text} is not a number, so ${name} was not set.`);
  return number;
}

const maxDateLength = 200;

function dateValue(value: JsonValue, name: string, timeZone: string | null): JsonValue {
  if (isRecord(value)) return value;
  const text = optionalText(value);
  if (!text) return null;
  if (text.length > maxDateLength) {
    throw new Error(`The value for ${name} is too long to be a date, so it was not set.`);
  }
  const [start = "", end] = text
    .split(/\s*(?:\/|\s→\s|\sto\s)\s*/)
    .map((part) => part.replace(/^(\d{4}-\d{2}-\d{2}) (?=\d{2}:)/, "$1T"));
  for (const part of [start, end]) {
    if (part !== undefined && Number.isNaN(Date.parse(part))) {
      throw new Error(
        `${part} is not a date, so ${name} was not set. Use a format like 2026-12-31 or 2026-12-31T09:00, and start/end for a range.`,
      );
    }
  }
  const hasZone = (part: string) => /(?:Z|[+-]\d{2}:?\d{2})$/i.test(part);
  const needsZone = [start, end].some((part) => part && part.includes("T") && !hasZone(part));
  return {
    start,
    end: end ?? null,
    ...(timeZone && needsZone ? { time_zone: timeZone } : {}),
  };
}

async function peopleValue(value: JsonValue, lookup: UserLookup) {
  const people: JsonRecord[] = [];
  for (const item of listOf(value)) {
    const id = item.includes("@") ? await lookup(item) : idOf(item, "user");
    people.push({ object: "user", id });
  }
  return people;
}

function fileValue(item: string): JsonRecord {
  const [maybeName, maybeUrl] = item.split("|").map((part) => part.trim());
  const url = maybeUrl ?? maybeName ?? "";
  let name = maybeUrl ? (maybeName ?? "") : "";
  if (!name) {
    try {
      name = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "") || url;
    } catch {
      name = url;
    }
  }
  return { name: name.slice(0, 100), type: "external", external: { url } };
}

function optionValue(value: JsonValue) {
  if (isRecord(value)) return value;
  const text = optionalText(value);
  return text ? { name: text } : null;
}

export async function propertyValueOf(
  type: string,
  name: string,
  value: JsonValue,
  options: { timeZone: string | null; lookup: UserLookup },
): Promise<JsonValue> {
  if (readOnlyTypes.has(type)) {
    throw new Error(`${name} is a ${type.replace(/_/g, " ")} property, which Notion fills in.`);
  }
  const text = textOf(value ?? "");
  switch (type) {
    case "title":
    case "rich_text":
      return { [type]: Array.isArray(value) ? value : richTextOf(text) };
    case "number":
      return { number: numberValue(value, name) };
    case "checkbox":
      return { checkbox: isYes(value) };
    case "select":
    case "status":
      return { [type]: optionValue(value) };
    case "multi_select":
      return { multi_select: listOf(value).map((item) => ({ name: item })) };
    case "date":
      return { date: dateValue(value, name, options.timeZone) };
    case "people":
      return { people: await peopleValue(value, options.lookup) };
    case "relation":
      return { relation: listOf(value).map((item) => ({ id: idOf(item, "page") })) };
    case "files":
      return { files: listOf(value).map(fileValue) };
    case "url":
    case "email":
    case "phone_number":
      return { [type]: optionalText(value) };
    default:
      if (isRecord(value)) return { [type]: value };
      throw new Error(
        `${name} is a ${type.replace(/_/g, " ")} property. Set it with Properties (JSON).`,
      );
  }
}

export async function propertiesOf(
  pairs: PropertyPair[],
  schema: Schema,
  options: { timeZone: string | null; lookup: UserLookup },
) {
  const properties: JsonRecord = {};
  for (const pair of pairs) {
    if (!pair.key.trim()) continue;
    const property = propertyOf(schema, pair.key);
    if (!property) throw missingProperty(schema, pair.key);
    properties[property.name] = await propertyValueOf(
      property.type,
      property.name,
      pair.value,
      options,
    );
  }
  return properties;
}

function personOf(value: JsonValue) {
  if (!isRecord(value)) return null;
  const email = isRecord(value.person) ? stringOf(value.person.email) : null;
  return { id: value.id ?? null, name: stringOf(value.name), email };
}

function fileUrl(file: JsonValue) {
  if (!isRecord(file)) return null;
  const kind = stringOf(file.type);
  const holder = kind ? file[kind] : null;
  return isRecord(holder) ? stringOf(holder.url) : null;
}

export function simplifyValue(property: JsonValue): JsonValue {
  if (!isRecord(property)) return property;
  const type = stringOf(property.type) ?? "";
  const value = property[type];
  switch (type) {
    case "title":
    case "rich_text":
      return plainTextOf(value);
    case "select":
    case "status":
      return isRecord(value) ? (value.name ?? null) : null;
    case "multi_select":
      return Array.isArray(value)
        ? value.map((item) => (isRecord(item) ? (item.name ?? null) : item))
        : [];
    case "people":
      return Array.isArray(value) ? value.map(personOf) : [];
    case "created_by":
    case "last_edited_by":
      return personOf(value ?? null);
    case "relation":
      return Array.isArray(value)
        ? value.map((item) => (isRecord(item) ? (item.id ?? null) : item))
        : [];
    case "files":
      return Array.isArray(value) ? value.map(fileUrl) : [];
    case "formula":
      return isRecord(value) ? (value[stringOf(value.type) ?? ""] ?? null) : null;
    case "rollup": {
      if (!isRecord(value)) return null;
      const kind = stringOf(value.type) ?? "";
      const inner = value[kind];
      return Array.isArray(inner) ? inner.map(simplifyValue) : (inner ?? null);
    }
    case "unique_id": {
      if (!isRecord(value)) return null;
      const prefix = stringOf(value.prefix);
      return prefix ? `${prefix}-${textOf(value.number ?? "")}` : (value.number ?? null);
    }
    case "verification":
      return isRecord(value) ? (value.state ?? null) : null;
    default:
      return value ?? null;
  }
}

export function simplifyProperties(properties: JsonValue | undefined): JsonRecord {
  const simple: JsonRecord = {};
  if (!isRecord(properties)) return simple;
  for (const [name, property] of Object.entries(properties)) {
    simple[name] = simplifyValue(property);
  }
  return simple;
}
