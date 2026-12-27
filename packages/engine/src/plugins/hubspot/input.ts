import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, maxSearchResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type Pair = { key: JsonValue; value: JsonValue };

export type Reference = { id: string; query: Record<string, string> };

export const maxListResults = 1000;

export const sortDirections = ["ascending", "descending"] as const;

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const propertyPattern = /^[a-z_][a-z0-9_]*$/i;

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

// A record link ends in the ID, as in app.hubspot.com/contacts/1234/record/0-1/5678.
function linkedIdOf(text: string) {
  if (!/^(https?:\/\/)?app(-[a-z0-9]+)?\.hubspot\.com\//i.test(text)) return null;
  const path = text.replace(/[?#].*$/, "").replace(/\/+$/, "");
  return /\/(\d+)$/.exec(path)?.[1] ?? null;
}

export function idOf(value: JsonValue | undefined, thing: string) {
  const text = requiredText(value, `the ID or link of the ${thing}`);
  const id = linkedIdOf(text) ?? text;
  if (!/^\d+$/.test(id)) {
    throw new Error(
      `${text} is not a HubSpot ${thing}. Use its record ID, such as 512, or its link.`,
    );
  }
  return id;
}

export function idsOf(value: JsonValue | undefined, thing: string) {
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,]/);
  return [...new Set(parts.map((part) => part.trim()).filter(Boolean))].map((part) =>
    idOf(part, thing),
  );
}

export function isEmail(text: string) {
  return emailPattern.test(text);
}

// A contact can be named by its email address, which HubSpot keeps unique.
export function contactReferenceOf(value: JsonValue | undefined): Reference {
  const text = requiredText(value, "the ID, email or link of the contact");
  if (isEmail(text)) return { id: text, query: { idProperty: "email" } };
  return { id: idOf(text, "contact"), query: {} };
}

export function propertyNamesOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,]/);
  const names = [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
  const invalid = names.find((name) => !propertyPattern.test(name));
  if (invalid) {
    throw new Error(
      `${invalid} is not a property name. Use the internal name HubSpot shows in the property settings, such as lifecyclestage.`,
    );
  }
  return names;
}

function propertyValueOf(value: JsonValue): JsonValue {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map((item) => textOf(item)).join(";");
  if (typeof value === "number" || typeof value === "boolean") return value;
  return textOf(value ?? "");
}

// A filled field sets its property and an empty one leaves it alone. A row under other
// properties is sent even when its value is empty, which is how a property is cleared.
export function propertiesOf(
  config: Record<string, JsonValue>,
  names: string[],
  pairs: Pair[],
): JsonRecord {
  const properties: JsonRecord = {};
  for (const name of names) {
    if (!isBlank(config[name])) properties[name] = propertyValueOf(config[name]!);
  }
  for (const pair of pairs) {
    const key = optionalText(pair.key);
    if (!key) continue;
    if (!propertyPattern.test(key)) {
      throw new Error(
        `${key} is not a property name. Use the internal name HubSpot shows in the property settings, such as lifecyclestage.`,
      );
    }
    properties[key] = propertyValueOf(pair.value);
  }
  return properties;
}

export function limitOf(value: JsonValue | undefined, fallback: number, max = maxListResults) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > max) {
    throw new Error(`Most results must be a whole number from 1 to ${max}.`);
  }
  return number;
}

export function searchLimitOf(value: JsonValue | undefined, fallback: number) {
  return limitOf(value, fallback, maxSearchResults);
}

export function timeOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  const time = /^\d{13}$/.test(text)
    ? Number(text)
    : /^\d{10}$/.test(text)
      ? Number(text) * 1000
      : Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(
      `${label} is not a date. Use a format like 2026-12-31 or 2026-12-31T09:00:00Z.`,
    );
  }
  return new Date(time).toISOString();
}

function parsedOf(value: JsonValue | undefined, label: string): JsonValue {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(`${label} is not valid JSON.`);
  }
}

// The advanced filter takes HubSpot's own filterGroups, or one group written as a list of filters.
export function filterGroupsOf(pairs: Pair[], advanced: JsonValue | undefined): JsonValue[] {
  const filters = pairs.flatMap((pair) => {
    const propertyName = optionalText(pair.key);
    if (!propertyName) return [];
    return [{ propertyName, operator: "EQ", value: textOf(pair.value ?? "").trim() }];
  });
  if (isBlank(advanced)) return filters.length > 0 ? [{ filters }] : [];
  const parsed = parsedOf(advanced, "Filter groups");
  const groups = isRecord(parsed) ? listOf(parsed.filterGroups) : listOf(parsed);
  if (groups.length === 0) {
    throw new Error(
      'Filter groups must be a list such as [{ "filters": [{ "propertyName": "amount", "operator": "GT", "value": "1000" }] }].',
    );
  }
  const shaped = groups.every((group) => isRecord(group) && Array.isArray(group.filters))
    ? groups
    : [{ filters: groups }];
  if (filters.length === 0) return shaped;
  return shaped.map((group) => ({
    ...(group as JsonRecord),
    filters: [...listOf((group as JsonRecord).filters), ...filters],
  }));
}

export function sortsOf(
  property: JsonValue | undefined,
  direction: (typeof sortDirections)[number],
): JsonValue[] {
  const propertyName = optionalText(property);
  if (!propertyName) return [];
  return [{ propertyName, direction: direction === "descending" ? "DESCENDING" : "ASCENDING" }];
}
