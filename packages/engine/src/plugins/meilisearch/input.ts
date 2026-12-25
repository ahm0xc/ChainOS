import { parseTemplate, resolveJsonSource, textOf } from "../../expressions.ts";
import type { Evaluate } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { Pair } from "../contract.ts";
import { isOneExpression, splitParts, textOfParts } from "../template-parts.ts";
import { isRecord } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const indexUidPattern = /^[A-Za-z0-9_-]+$/;
const documentIdPattern = /^[A-Za-z0-9_-]+$/;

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

export function ratioOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!(number >= 0 && number <= 1)) {
    throw new Error("Semantic ratio must be a number from 0 to 1.");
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

function objectListOf(value: JsonValue | undefined, label: string) {
  if (isBlank(value)) throw new Error(`Enter the ${label.toLowerCase()}.`);
  const parsed = jsonOf(value, label);
  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length === 0) throw new Error(`There are no ${label.toLowerCase()} to send.`);
  if (!list.every((item) => isRecord(item))) {
    throw new Error(`${label} must be a JSON object or a list of objects.`);
  }
  return list;
}

export function documentsOf(value: JsonValue | undefined) {
  return objectListOf(value, "Documents");
}

export function queriesOf(value: JsonValue | undefined) {
  const queries = objectListOf(value, "Queries");
  for (const query of queries) indexUidOf(query.indexUid, "an indexUid in every query");
  return queries;
}

export function filterOf(value: JsonValue | undefined): JsonValue | null {
  if (isBlank(value)) return null;
  const isList = typeof value === "string" && value.trim().startsWith("[");
  const filter = isList ? jsonOf(value, "Filter") : value!;
  if (Array.isArray(filter)) return filter.length > 0 ? filter : null;
  if (typeof filter !== "string") {
    throw new Error("Filter must be a filter expression or a JSON list of expressions.");
  }
  return filter.trim();
}

export function listFieldOf(value: JsonValue | undefined, label: string) {
  if (isBlank(value)) return null;
  const isList = typeof value === "string" && value.trim().startsWith("[");
  const parsed = isList ? jsonOf(value, label) : value!;
  const items = (Array.isArray(parsed) ? parsed : textOf(parsed).split(/[,\n]/))
    .map((item) => textOf(item ?? "").trim())
    .filter(Boolean);
  return items.length > 0 ? items : null;
}

export function indexUidOf(value: JsonValue | undefined, label = "an index") {
  const uid = requireText(value, `Enter ${label}.`);
  if (!indexUidPattern.test(uid)) {
    throw new Error(`${uid} is not an index UID. Use letters, numbers, - and _.`);
  }
  return uid;
}

export function documentIdOf(value: JsonValue | undefined) {
  const id = requireText(value, "Enter a document ID.");
  if (!documentIdPattern.test(id)) {
    throw new Error(`${id} is not a document ID. It can have letters, numbers, - and _.`);
  }
  return id;
}

export function documentIdsOf(value: JsonValue | undefined) {
  const ids = listFieldOf(value, "Document IDs");
  if (!ids) throw new Error("Enter the document IDs.");
  return ids.map((id) => documentIdOf(id));
}

// IDs are only separated where the author typed a comma or a line break, so a value from outside
// cannot name more documents. An expression that is the whole field can still hand over a list.
export async function templatedDocumentIdsOf(
  value: JsonValue | undefined,
  source: JsonValue | undefined,
  evaluate: Evaluate,
) {
  const parts = typeof source === "string" ? parseTemplate(source) : [];
  if (!parts.some((part) => part.kind === "expression")) return documentIdsOf(value);
  if (isOneExpression(parts)) {
    const isOneId = typeof value === "string" && !value.trim().startsWith("[");
    return documentIdsOf(isOneId ? [value] : value);
  }
  const written = String(source).trim();
  if (written.startsWith("[")) return documentIdsOf(await resolveJsonSource(written, evaluate));
  const ids: string[] = [];
  for (const item of splitParts(parts, /[\n,]/)) ids.push(await textOfParts(item, evaluate));
  return documentIdsOf(ids);
}

export function taskUidOf(value: JsonValue | undefined) {
  if (isBlank(value)) throw new Error("Enter a task UID.");
  return integerOf(value, {
    label: "Task UID",
    min: 0,
    max: Number.MAX_SAFE_INTEGER,
    fallback: 0,
  });
}

export function swapsOf(pairs: Pair[]) {
  const swaps = pairs
    .filter((pair) => !isBlank(pair.key) || !isBlank(pair.value))
    .map((pair) => ({
      indexes: [
        indexUidOf(pair.key, "both indexes of every swap"),
        indexUidOf(pair.value, "both indexes of every swap"),
      ],
    }));
  if (swaps.length === 0) throw new Error("Add at least one pair of indexes to swap.");
  return swaps;
}
