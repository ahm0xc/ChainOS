import type { JsonValue } from "../../graph.ts";
import { isRecord } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const apiHosts = ["https://api.github.com/", "https://uploads.github.com/"];

function camelOf(key: string) {
  return key.replace(/_([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
}

function isApiLink(key: string, value: JsonValue) {
  if (key !== "url" && !key.endsWith("_url")) return false;
  return typeof value === "string" && apiHosts.some((host) => value.startsWith(host));
}

// GitHub repeats dozens of API links on every object. They are dropped so the output shows
// the fields a workflow uses; links people can open, such as htmlUrl, stay.
export function shapeOf(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(shapeOf);
  if (!isRecord(value)) return value;
  const shaped: JsonRecord = {};
  for (const [key, item] of Object.entries(value)) {
    if (key === "node_id" || isApiLink(key, item)) continue;
    shaped[camelOf(key)] = shapeOf(item);
  }
  return shaped;
}
