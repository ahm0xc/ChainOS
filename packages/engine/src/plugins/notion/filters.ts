import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { JsonRecord } from "./api.ts";
import { idOf, isYes } from "./input.ts";
import { missingProperty, propertyOf } from "./properties.ts";
import type { PropertyPair, Schema, UserLookup } from "./properties.ts";

const emptyConditions = ["is_empty", "is_not_empty"];

const relativeDates = [
  "past_week",
  "past_month",
  "past_year",
  "next_week",
  "next_month",
  "next_year",
  "this_week",
];

const textConditions = [
  "equals",
  "does_not_equal",
  "contains",
  "does_not_contain",
  "starts_with",
  "ends_with",
  ...emptyConditions,
];

const numberConditions = [
  "equals",
  "does_not_equal",
  "greater_than",
  "less_than",
  "greater_than_or_equal_to",
  "less_than_or_equal_to",
  ...emptyConditions,
];

const conditionsByFilter: Record<string, string[]> = {
  checkbox: ["equals", "does_not_equal"],
  date: [
    "equals",
    "before",
    "after",
    "on_or_before",
    "on_or_after",
    ...emptyConditions,
    ...relativeDates,
  ],
  files: emptyConditions,
  multi_select: ["contains", "does_not_contain", ...emptyConditions],
  number: numberConditions,
  people: ["contains", "does_not_contain", ...emptyConditions],
  phone_number: textConditions,
  relation: ["contains", "does_not_contain", ...emptyConditions],
  rich_text: textConditions,
  select: ["equals", "does_not_equal", ...emptyConditions],
  status: ["equals", "does_not_equal", "group_equals", "group_does_not_equal", ...emptyConditions],
  unique_id: numberConditions.filter((condition) => !emptyConditions.includes(condition)),
  verification: ["status", "does_not_equal"],
};

const filterTypeOf: Record<string, string> = {
  title: "rich_text",
  email: "rich_text",
  url: "rich_text",
  created_by: "people",
  last_edited_by: "people",
  created_time: "timestamp",
  last_edited_time: "timestamp",
};

const symbols: Record<string, string> = {
  "=": "equals",
  "==": "equals",
  "!=": "does_not_equal",
  "<>": "does_not_equal",
  ">": "greater_than",
  "<": "less_than",
  ">=": "greater_than_or_equal_to",
  "<=": "less_than_or_equal_to",
};

const dateSymbols: Record<string, string> = {
  greater_than: "after",
  less_than: "before",
  greater_than_or_equal_to: "on_or_after",
  less_than_or_equal_to: "on_or_before",
};

const timestamps = ["created_time", "last_edited_time"];

export const directions = ["ascending", "descending"] as const;

function splitCondition(text: string, allowed: string[]) {
  const trimmed = text.trim();
  const symbol = trimmed.match(/^(==|!=|<>|>=|<=|=|>|<)\s*(.*)$/s);
  if (symbol) return { condition: symbols[symbol[1]!]!, rest: symbol[2] ?? "" };
  for (const condition of [...allowed].sort((a, b) => b.length - a.length)) {
    const pattern = new RegExp(`^${condition.split("_").join("[\\s_]+")}(?:\\s+|$)`, "i");
    const match = trimmed.match(pattern);
    if (match) return { condition, rest: trimmed.slice(match[0].length) };
  }
  return null;
}

function conditionOf(filterType: string, text: string, label: string) {
  const allowed = conditionsByFilter[filterType] ?? [];
  const split = splitCondition(text, allowed);
  if (!split) {
    throw new Error(
      `${label} needs a condition such as ${allowed.slice(0, 4).join(", ")}, followed by a value. ${text ? `"${text}" does not start with one.` : ""}`.trim(),
    );
  }
  const condition =
    filterType === "date" ? (dateSymbols[split.condition] ?? split.condition) : split.condition;
  if (!allowed.includes(condition)) {
    throw new Error(
      `${label} cannot use ${condition.replace(/_/g, " ")}. Use one of ${allowed.join(", ")}.`,
    );
  }
  return { condition, rest: split.rest.trim() };
}

async function valueOf(
  filterType: string,
  condition: string,
  rest: string,
  label: string,
  lookup: UserLookup,
): Promise<JsonValue> {
  if (emptyConditions.includes(condition)) return true;
  if (relativeDates.includes(condition)) return {};
  switch (filterType) {
    case "checkbox":
      return isYes(rest);
    case "number":
    case "unique_id": {
      const number = Number(rest.replace(/^[A-Za-z]+-/, ""));
      if (!rest || !Number.isFinite(number)) throw new Error(`${label} needs a number.`);
      return number;
    }
    case "date":
      if (!rest) throw new Error(`${label} needs a date, such as 2026-12-31 or today.`);
      return rest;
    case "people":
      if (rest === "me") return rest;
      return rest.includes("@") ? lookup(rest) : idOf(rest, "user");
    case "relation":
      return idOf(rest, "page");
    default:
      return rest;
  }
}

async function filterOf(pair: PropertyPair, schema: Schema, lookup: UserLookup) {
  const key = pair.key.trim();
  const text = textOf(pair.value ?? "");
  const property = propertyOf(schema, key);
  const timestamp = !property && timestamps.includes(key.toLowerCase().replace(/\s+/g, "_"));
  if (!property && !timestamp) throw missingProperty(schema, key);
  const type = property?.type ?? key.toLowerCase().replace(/\s+/g, "_");
  const filterType = filterTypeOf[type] ?? type;
  if (filterType === "formula" || filterType === "rollup") {
    throw new Error(`${key} is a ${filterType} property. Filter it with Filter (JSON).`);
  }
  if (filterType === "timestamp") {
    const { condition, rest } = conditionOf("date", text, key);
    return {
      timestamp: type,
      [type]: { [condition]: await valueOf("date", condition, rest, key, lookup) },
    };
  }
  if (!conditionsByFilter[filterType]) {
    throw new Error(
      `${key} is a ${type.replace(/_/g, " ")} property. Filter it with Filter (JSON).`,
    );
  }
  const { condition, rest } = conditionOf(filterType, text, key);
  return {
    property: property!.name,
    [filterType]: {
      [condition]: await valueOf(filterType, condition, rest, key, lookup),
    },
  };
}

export async function filterFromPairs(
  pairs: PropertyPair[],
  match: "all" | "any",
  schema: Schema,
  lookup: UserLookup,
): Promise<JsonRecord | null> {
  const filters: JsonRecord[] = [];
  for (const pair of pairs) {
    if (pair.key.trim()) filters.push(await filterOf(pair, schema, lookup));
  }
  if (filters.length === 0) return null;
  if (filters.length === 1) return filters[0]!;
  return { [match === "all" ? "and" : "or"]: filters };
}

export function sortsFromPairs(pairs: PropertyPair[], schema: Schema): JsonRecord[] {
  return pairs
    .filter((pair) => pair.key.trim())
    .map((pair): JsonRecord => {
      const key = pair.key.trim();
      const word = textOf(pair.value ?? "")
        .trim()
        .toLowerCase();
      const direction = word.startsWith("desc") ? "descending" : "ascending";
      if (word && !/^(asc|desc)/.test(word)) {
        throw new Error(`Sort ${key} by ascending or descending, not ${word}.`);
      }
      const property = propertyOf(schema, key);
      if (property) return { property: property.name, direction };
      const timestamp = key.toLowerCase().replace(/\s+/g, "_");
      if (timestamps.includes(timestamp)) return { timestamp, direction };
      throw missingProperty(schema, key);
    });
}
