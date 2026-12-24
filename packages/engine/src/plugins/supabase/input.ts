import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { Pair } from "../contract.ts";
import { isRecord } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const filterOperators = [
  "eq",
  "neq",
  "gt",
  "gte",
  "lt",
  "lte",
  "like",
  "ilike",
  "is",
  "in",
] as const;

export type FilterOperator = (typeof filterOperators)[number];

export type Filter = { column: string; operator: FilterOperator; value: JsonValue };

const reservedParams = new Set([
  "select",
  "order",
  "limit",
  "offset",
  "on_conflict",
  "columns",
  "and",
  "or",
]);
const columnPattern = /^[^.,():"\\&=?#]+$/;
const schemaPattern = /^[A-Za-z_][A-Za-z0-9_$]*$/;
const functionPattern = /^[A-Za-z0-9_-]+$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headerNamePattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const reservedHeaders = new Set(["content-length", "transfer-encoding", "host", "connection"]);

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalTextOf(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requireText(value: JsonValue | undefined, message: string) {
  const text = optionalTextOf(value);
  if (!text) throw new Error(message);
  return text;
}

export function integerOf(
  value: JsonValue | undefined,
  rule: { label: string; min: number; max: number; fallback: number },
) {
  if (isBlank(value)) return rule.fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < rule.min || number > rule.max) {
    throw new Error(`${rule.label} must be a whole number from ${rule.min} to ${rule.max}.`);
  }
  return number;
}

function jsonOf(value: JsonValue | undefined, label: string): JsonValue {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(`${label} is not valid JSON. Check for a missing quote, comma or bracket.`);
  }
}

export function objectOf(value: JsonValue | undefined, label: string): JsonRecord | null {
  if (isBlank(value)) return null;
  const parsed = jsonOf(value, label);
  if (!isRecord(parsed)) throw new Error(`${label} must be a JSON object.`);
  return parsed;
}

export function rowsOf(value: JsonValue | undefined) {
  if (isBlank(value)) throw new Error("Enter the rows.");
  const parsed = jsonOf(value, "Rows");
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  if (rows.length === 0) throw new Error("There are no rows to send.");
  if (!rows.every((row) => isRecord(row))) {
    throw new Error("Rows must be a JSON object or a list of objects.");
  }
  return rows;
}

export function columnOf(value: JsonValue | undefined, label: string) {
  const column = requireText(value, `Enter ${label}.`);
  if (!columnPattern.test(column) || reservedParams.has(column.toLowerCase())) {
    throw new Error(`${column} cannot be used as a column name here.`);
  }
  return column;
}

export function columnListOf(value: JsonValue | undefined) {
  if (isBlank(value)) return null;
  const columns = textOf(value ?? "")
    .split(",")
    .map((column) => column.trim())
    .filter(Boolean)
    .map((column) => columnOf(column, "a column"));
  return columns.join(",");
}

export function filtersOf(value: JsonValue | undefined): Filter[] {
  if (isBlank(value)) return [];
  const parsed = jsonOf(value, "Filters");
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map((item) => {
    if (!isRecord(item)) {
      throw new Error('Each filter looks like { "column": "id", "operator": "eq", "value": 1 }.');
    }
    const name = optionalTextOf(item.operator) ?? "eq";
    const operator = filterOperators.find((candidate) => candidate === name);
    if (!operator) {
      throw new Error(`${name} is not a filter operator. Use ${filterOperators.join(", ")}.`);
    }
    return {
      column: columnOf(item.column, "a column for every filter"),
      operator,
      value: item.value === undefined ? null : item.value,
    };
  });
}

function quoted(value: JsonValue) {
  return `"${textOf(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

function operandOf({ column, operator, value }: Filter) {
  if (operator === "is") {
    const text = value === null ? "null" : textOf(value).trim().toLowerCase();
    if (!["null", "true", "false", "unknown"].includes(text)) {
      throw new Error(`The is filter on ${column} takes null, true, false or unknown.`);
    }
    return text;
  }
  if (value === null) {
    throw new Error(
      `The filter on ${column} has no value. Use the is operator to match empty values.`,
    );
  }
  if (operator === "in") {
    const items = Array.isArray(value)
      ? value
      : textOf(value)
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
    if (items.length === 0) throw new Error(`The in filter on ${column} has no values.`);
    return `(${items.map(quoted).join(",")})`;
  }
  return textOf(value);
}

export function filterParamsOf(filters: Filter[], params = new URLSearchParams()) {
  for (const filter of filters) {
    params.append(filter.column, `${filter.operator}.${operandOf(filter)}`);
  }
  return params;
}

export function requiredFiltersOf(value: JsonValue | undefined, action: string) {
  const filters = filtersOf(value);
  if (filters.length === 0) {
    throw new Error(`Add at least one filter, so that this does not ${action} the whole table.`);
  }
  return filters;
}

export function segmentOf(value: JsonValue | undefined, label: string) {
  const name = requireText(value, `Enter ${label}.`);
  if (/[/\\]/.test(name) || name === "." || name === "..") {
    throw new Error(`${name} cannot be used as ${label}.`);
  }
  return encodeURIComponent(name);
}

export function schemaNameOf(value: JsonValue | undefined) {
  const schema = optionalTextOf(value) ?? "public";
  if (!schemaPattern.test(schema)) throw new Error(`${schema} is not a valid schema name.`);
  return schema;
}

export function objectPathOf(value: JsonValue | undefined) {
  const path = requireText(value, "Enter a file path.").replace(/^\/+/, "");
  const segments = path.split("/");
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
    throw new Error(`${path} is not a file path. It cannot have empty, . or .. parts.`);
  }
  return { path, encoded: segments.map(encodeURIComponent).join("/") };
}

export function functionNameOf(value: JsonValue | undefined) {
  const name = requireText(value, "Enter the function name.");
  if (!functionPattern.test(name)) {
    throw new Error(`${name} is not a function name. Use letters, numbers, - and _.`);
  }
  return name;
}

export function userIdOf(value: JsonValue | undefined) {
  const id = requireText(value, "Enter a user ID.");
  if (!uuidPattern.test(id)) throw new Error(`${id} is not a user ID. It is a UUID.`);
  return id;
}

export function headerPairsOf(pairs: Pair[]) {
  const headers: Record<string, string> = {};
  for (const pair of pairs) {
    const name = pair.key.trim();
    if (!name) continue;
    if (!headerNamePattern.test(name) || reservedHeaders.has(name.toLowerCase())) {
      throw new Error(`${name} cannot be used as a header name.`);
    }
    if (/[\r\n\0]/.test(pair.value)) {
      throw new Error(`The header ${name} has a line break or null character in its value.`);
    }
    headers[name] = pair.value;
  }
  return headers;
}
