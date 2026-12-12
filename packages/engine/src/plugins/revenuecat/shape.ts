import type { JsonValue } from "../../graph.ts";
import { isRecord } from "./api.ts";

function camelOf(key: string) {
  return key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

function isoOf(value: number) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

export function shapeOf(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(shapeOf);
  if (!isRecord(value)) return value;
  if (value.object === "list" && Array.isArray(value.items)) return value.items.map(shapeOf);
  const shaped: Record<string, JsonValue> = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "object" || key.endsWith("_iso8601")) continue;
    const name = camelOf(key);
    shaped[name] = name.endsWith("At") && typeof item === "number" ? isoOf(item) : shapeOf(item);
  }
  return shaped;
}

export function shapeAll(items: JsonValue[]) {
  return items.map(shapeOf);
}
