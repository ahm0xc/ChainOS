import { parseTemplate, textOf } from "../../expressions.ts";
import type { Evaluate, TemplatePart } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { Pair } from "../contract.ts";
import { filledTextOf, splitParts } from "../template-parts.ts";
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

const leadingPadding = /^\s*\/*/;

function templateOf(source: JsonValue | undefined) {
  if (typeof source !== "string") return null;
  const parts = parseTemplate(source);
  return parts.some((part) => part.kind === "expression") ? parts : null;
}

function typedKeyOf(text: string) {
  return text.trim().replace(leadingPadding, "");
}

// Only what the author typed around the expressions is tidied. Characters that come from a value,
// such as a leading slash or a trailing space in a listed key, belong to the key.
function filledKeyOf(text: string, parts: TemplatePart[]) {
  const first = parts[0]!;
  const last = parts.at(-1)!;
  if (parts.length === 1 && first.kind === "text") return typedKeyOf(text);
  const head = first.kind === "text" ? first.value : "";
  const tail = last.kind === "text" ? last.value : "";
  const middle = text.slice(head.length, text.length - tail.length);
  return head.replace(leadingPadding, "") + middle + tail.trimEnd();
}

export function keyOf(
  value: JsonValue | undefined,
  source: JsonValue | undefined,
  label = "a file key",
) {
  const text = textOf(value ?? "");
  const parts = templateOf(source);
  const key = parts ? filledKeyOf(text, parts) : typedKeyOf(text);
  if (!key.trim()) throw new Error(`Enter ${label}.`);
  return checkedKeyOf(key);
}

async function keyLinesOf(parts: TemplatePart[], evaluate: Evaluate) {
  const keys: string[] = [];
  for (const line of splitParts(parts, /\r?\n/)) {
    if (line.length > 0) keys.push(filledKeyOf(await filledTextOf(line, evaluate), line));
  }
  return keys;
}

export async function keyListOf(
  value: JsonValue | undefined,
  source: JsonValue | undefined,
  evaluate: Evaluate,
) {
  const parts = templateOf(source);
  const items = Array.isArray(value)
    ? value.map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object" && !Array.isArray(item)) {
          if (typeof item.key === "string") return item.key;
        }
        throw new Error("Each entry in the list of keys must be text, or have a key field.");
      })
    : !parts
      ? textOf(value ?? "")
          .split("\n")
          .map(typedKeyOf)
      : parts.length === 1
        ? [textOf(value ?? "")]
        : await keyLinesOf(parts, evaluate);
  return [...new Set(items.filter((key) => key.trim()))].map(checkedKeyOf);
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
