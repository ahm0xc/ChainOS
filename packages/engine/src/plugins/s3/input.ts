import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { Pair } from "../contract.ts";
import { assertBucketName } from "./api.ts";
import type { S3Connection } from "./api.ts";

const metadataNamePattern = /^[a-z0-9._-]+$/;
const headerValuePattern = /^[\x20-\x7e]*$/;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalTextOf(value: JsonValue | undefined) {
  return textOf(value ?? "").trim() || null;
}

export function bucketOf(value: JsonValue | undefined, connection: S3Connection) {
  const bucket = optionalTextOf(value) ?? connection.defaultBucket;
  if (!bucket) {
    throw new Error("Enter a bucket, or set a default bucket on the plugin.");
  }
  return assertBucketName(bucket);
}

export function checkedKeyOf(key: string) {
  if (key.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new Error(`${key} cannot be used as a file key. It cannot have . or .. parts.`);
  }
  return key;
}

export function keyOf(value: JsonValue | undefined, label = "a file key") {
  const key = optionalTextOf(value)?.replace(/^\/+/, "");
  if (!key) throw new Error(`Enter ${label}.`);
  return checkedKeyOf(key);
}

export function keyListOf(value: JsonValue | undefined) {
  const items = Array.isArray(value)
    ? value.map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && !Array.isArray(item)) {
          if (typeof item.key === "string") return item.key;
        }
        throw new Error("Each entry in the list of keys must be text, or have a key field.");
      })
    : textOf(value ?? "")
        .split("\n")
        .map((line) => line.trim().replace(/^\/+/, ""));
  return [...new Set(items.filter(Boolean))].map(checkedKeyOf);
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

export function headerValueOf(value: string, label: string) {
  if (!headerValuePattern.test(value)) {
    throw new Error(`${label} can only hold plain ASCII characters on one line.`);
  }
  return value.trim();
}

export function metadataHeadersOf(pairs: Pair[]) {
  const headers: Record<string, string> = {};
  for (const pair of pairs) {
    const name = pair.key.trim().toLowerCase();
    if (!name) continue;
    if (!metadataNamePattern.test(name)) {
      throw new Error(`${pair.key} cannot be a metadata name. Use letters, numbers, ., - and _.`);
    }
    headers[`x-amz-meta-${name}`] = headerValueOf(pair.value, `The metadata value of ${name}`);
  }
  return headers;
}
