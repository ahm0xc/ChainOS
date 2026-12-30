import { resolveTemplate, textOf } from "../../expressions.ts";
import type { Evaluate } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";

export type JsonRecord = { [key: string]: JsonValue };

export const maxListItems = 100_000;

export const conditionOperators = [
  "equals",
  "notEquals",
  "contains",
  "notContains",
  "startsWith",
  "endsWith",
  "greaterThan",
  "greaterOrEqual",
  "lessThan",
  "lessOrEqual",
  "exists",
  "notExists",
  "isEmpty",
  "isNotEmpty",
] as const;

export type ConditionOperator = (typeof conditionOperators)[number];

export type Condition = { field: string; operator: ConditionOperator; value: JsonValue };

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function pathOf(text: string) {
  return text
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

export function namesOf(text: string) {
  return text
    .split(",")
    .map((name) => name.trim())
    .filter((name) => name !== "");
}

export function pathsOf(text: string) {
  return namesOf(text)
    .map(pathOf)
    .filter((path) => path.length > 0);
}

export function lastOf(path: string[]) {
  return path[path.length - 1] ?? "";
}

export function valueAt(item: JsonValue | undefined, path: string[]): JsonValue | undefined {
  let current = item;
  for (const part of path) {
    if (Array.isArray(current)) {
      current = /^\d+$/.test(part) ? current[Number(part)] : undefined;
    } else if (isRecord(current) && Object.hasOwn(current, part)) {
      current = current[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function withValueAt(
  item: JsonValue | undefined,
  path: string[],
  value: JsonValue,
): JsonValue {
  const [head, ...rest] = path;
  if (head === undefined) return value;
  if (Array.isArray(item) && /^\d+$/.test(head)) {
    const copy = [...item];
    const index = Number(head);
    while (copy.length < index) copy.push(null);
    copy[index] = withValueAt(copy[index], rest, value);
    return copy;
  }
  const base = isRecord(item) ? item : {};
  const inner = Object.hasOwn(base, head) ? base[head] : undefined;
  return { ...base, [head]: withValueAt(inner, rest, value) };
}

export function withoutValueAt(item: JsonValue, path: string[]): JsonValue {
  const [head, ...rest] = path;
  if (head === undefined) return item;
  if (Array.isArray(item)) {
    if (!/^\d+$/.test(head) || Number(head) >= item.length) return item;
    const index = Number(head);
    if (rest.length === 0) return item.filter((_, at) => at !== index);
    return item.map((inner, at) => (at === index ? withoutValueAt(inner, rest) : inner));
  }
  if (!isRecord(item) || !Object.hasOwn(item, head)) return item;
  if (rest.length === 0) {
    return Object.fromEntries(Object.entries(item).filter(([key]) => key !== head));
  }
  return { ...item, [head]: withoutValueAt(item[head]!, rest) };
}

export function pick(item: JsonValue, paths: string[][]): JsonValue {
  let picked: JsonValue = {};
  for (const path of paths) {
    const value = valueAt(item, path);
    if (value !== undefined) picked = withValueAt(picked, path, value);
  }
  return picked;
}

function sorted(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(sorted);
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sorted(value[key]!)]),
    );
  }
  return value;
}

export function stableJson(value: JsonValue | undefined) {
  return value === undefined ? "" : JSON.stringify(sorted(value));
}

// Text and numbers that read the same match, so an id of 7 joins an id of "7".
export function matchKeyOf(item: JsonValue, paths: string[][]) {
  if (paths.length === 0) return stableJson(item);
  const parts: string[] = [];
  for (const path of paths) {
    const value = valueAt(item, path);
    if (value === undefined || value === null) return null;
    parts.push(typeof value === "object" ? stableJson(value) : String(value));
  }
  return JSON.stringify(parts);
}

function rankOf(value: JsonValue) {
  if (typeof value === "number") return 0;
  if (typeof value === "string") return 1;
  if (typeof value === "boolean") return 2;
  return 3;
}

function compareText(left: string, right: string) {
  return left.localeCompare(right, "en", { numeric: true });
}

export function compareValues(left: JsonValue | undefined, right: JsonValue | undefined) {
  const isLeftMissing = left === undefined || left === null;
  const isRightMissing = right === undefined || right === null;
  if (isLeftMissing || isRightMissing) return Number(isLeftMissing) - Number(isRightMissing);
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "string" && typeof right === "string") {
    const a = numberOf(left);
    const b = numberOf(right);
    return a !== null && b !== null && a !== b ? a - b : compareText(left, right);
  }
  if (typeof left === "boolean" && typeof right === "boolean") return Number(left) - Number(right);
  const rank = rankOf(left) - rankOf(right);
  if (rank !== 0) return rank;
  return compareText(stableJson(left), stableJson(right));
}

export function numberOf(value: JsonValue | undefined) {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isEmptyValue(value: JsonValue | undefined) {
  if (value === undefined || value === null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  return isRecord(value) && Object.keys(value).length === 0;
}

function sameValue(left: JsonValue | undefined, right: JsonValue, ignoreCase: boolean) {
  if (left === undefined) return false;
  if (typeof left === "object" && left !== null) return stableJson(left) === stableJson(right);
  if (typeof right === "object" && right !== null) return false;
  const a = String(left);
  const b = String(right);
  return ignoreCase ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function containsValue(actual: JsonValue | undefined, expected: JsonValue, ignoreCase: boolean) {
  if (Array.isArray(actual)) return actual.some((inner) => sameValue(inner, expected, ignoreCase));
  if (typeof actual !== "string") return false;
  const needle = textOf(expected);
  return ignoreCase ? actual.toLowerCase().includes(needle.toLowerCase()) : actual.includes(needle);
}

function orderOf(actual: JsonValue | undefined, expected: JsonValue) {
  if (actual === undefined || actual === null) return null;
  const left = numberOf(actual);
  const right = numberOf(expected);
  if (left !== null && right !== null) return left - right;
  if (typeof actual === "object" || typeof expected === "object") return null;
  return compareText(String(actual), String(expected));
}

export function matchesCondition(item: JsonValue, condition: Condition, ignoreCase: boolean) {
  const actual = valueAt(item, pathOf(condition.field));
  const expected = condition.value;
  const edge = (text: string) => (ignoreCase ? text.toLowerCase() : text);
  const order = orderOf(actual, expected);
  switch (condition.operator) {
    case "equals":
      return sameValue(actual, expected, ignoreCase);
    case "notEquals":
      return !sameValue(actual, expected, ignoreCase);
    case "contains":
      return containsValue(actual, expected, ignoreCase);
    case "notContains":
      return !containsValue(actual, expected, ignoreCase);
    case "startsWith":
      return typeof actual === "string" && edge(actual).startsWith(edge(textOf(expected)));
    case "endsWith":
      return typeof actual === "string" && edge(actual).endsWith(edge(textOf(expected)));
    case "greaterThan":
      return order !== null && order > 0;
    case "greaterOrEqual":
      return order !== null && order >= 0;
    case "lessThan":
      return order !== null && order < 0;
    case "lessOrEqual":
      return order !== null && order <= 0;
    case "exists":
      return actual !== undefined && actual !== null;
    case "notExists":
      return actual === undefined || actual === null;
    case "isEmpty":
      return isEmptyValue(actual);
    case "isNotEmpty":
      return !isEmptyValue(actual);
  }
}

function parsedList(text: string) {
  if (!text.trim().startsWith("[")) return null;
  try {
    const parsed = JSON.parse(text) as JsonValue;
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function listOf(value: JsonValue, label: string): JsonValue[] {
  if (Array.isArray(value)) return value;
  const parsed = typeof value === "string" ? parsedList(value) : null;
  if (parsed) return parsed;
  throw new Error(`${label} must be a list, for example {{ nodes.http_1.body.items }}.`);
}

export function listOrEmpty(value: JsonValue, label: string): JsonValue[] {
  return value === null || value === "" ? [] : listOf(value, label);
}

export async function resolveList(source: string, evaluate: Evaluate, label = "Items") {
  return listOf(await resolveTemplate(source, evaluate), label);
}

export function capped(items: JsonValue[], label: string) {
  if (items.length > maxListItems) {
    throw new Error(
      `${label} would hold ${items.length} items. A list can hold at most ${maxListItems}.`,
    );
  }
  return items;
}

export function summaryKeyOf(summary: { field: string; operation: string }) {
  const field = pathOf(summary.field)
    .join("_")
    .replace(/[^a-zA-Z0-9_]+/g, "_");
  return field ? `${summary.operation}_${field}` : summary.operation;
}

export function uniqueNames(names: string[]) {
  const used = new Set<string>();
  return names.map((name) => {
    let unique = name;
    for (let count = 2; used.has(unique); count++) unique = `${name}_${count}`;
    used.add(unique);
    return unique;
  });
}

// Two paths that end in the same name are told apart by their whole path.
export function namesOfPaths(paths: string[][], separator: string) {
  const counts = new Map<string, number>();
  for (const path of paths) counts.set(lastOf(path), (counts.get(lastOf(path)) ?? 0) + 1);
  return paths.map((path) => (counts.get(lastOf(path))! > 1 ? path.join(separator) : lastOf(path)));
}

export function aggregateKeysOf(rows: { field: string; as: string }[]) {
  const unnamed = rows.filter((row) => row.as.trim() === "").map((row) => pathOf(row.field));
  const fallbacks = namesOfPaths(unnamed, "_");
  return uniqueNames(rows.map((row) => row.as.trim() || fallbacks.shift()!));
}

export function summaryKeysOf(
  groupPaths: string[][],
  summaries: { field: string; operation: string }[],
) {
  const keys = uniqueNames([...namesOfPaths(groupPaths, "_"), ...summaries.map(summaryKeyOf)]);
  return { groups: keys.slice(0, groupPaths.length), summaries: keys.slice(groupPaths.length) };
}
