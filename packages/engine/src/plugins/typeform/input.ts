import { parseTemplate, textOf } from "../../expressions.ts";
import type { Evaluate } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isOneExpression, splitParts, textOfParts, writtenPartsOf } from "../template-parts.ts";
import { apiHosts, maxListResults } from "./api.ts";

export const responseStatuses = ["completed", "partial", "both"] as const;

export const orders = ["newest", "oldest"] as const;

export const formStates = ["keep", "open", "closed"] as const;

const idPattern = /^[A-Za-z0-9_-]+$/;

const formUrlPattern = /typeform\.com\/(?:to|form)\/([A-Za-z0-9_-]+)/i;

const fileUrlPattern =
  /^\/(?:forms\/[\w-]+\/responses\/[\w-]+\/fields\/[\w-]+\/files|responses\/files\/[\w-]+)\/[^/]+$/;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function idOf(value: JsonValue | undefined, label: string) {
  const id = textOf(value ?? "").trim();
  if (!id) throw new Error(`Enter a ${label}.`);
  if (!idPattern.test(id)) throw new Error(`${id} is not a ${label}.`);
  return id;
}

export function formIdOf(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  if (!text) throw new Error("Enter a form ID.");
  const id = formUrlPattern.exec(text)?.[1] ?? text;
  if (!idPattern.test(id)) {
    throw new Error(
      `${text} is not a form ID. Use the ID from the form's address, such as abc123 in form.typeform.com/to/abc123.`,
    );
  }
  return id;
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function timeOf(value: JsonValue | undefined, label: string) {
  if (isBlank(value)) return null;
  const text = textOf(value ?? "").trim();
  const time = /^\d+$/.test(text) ? Number(text) * 1000 : Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(`${label} is not a date. Use a format like 2026-12-31T00:00:00Z.`);
  }
  return new Date(time).toISOString().slice(0, 19);
}

export function linesOf(value: JsonValue | undefined) {
  const items = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,]/);
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}

function uniqueOf(items: string[]) {
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}

export async function responseIdsOf(
  source: JsonValue | undefined,
  value: JsonValue,
  evaluate: Evaluate,
) {
  if (typeof source === "string" && isOneExpression(parseTemplate(source))) {
    return uniqueOf((Array.isArray(value) ? value : [value]).map((item) => textOf(item)));
  }
  const parts = writtenPartsOf(source);
  if (!parts) return linesOf(value);
  const ids: string[] = [];
  for (const item of splitParts(parts, /[\n,]/)) ids.push(await textOfParts(item, evaluate));
  return uniqueOf(ids);
}

export function choiceLabelsOf(value: JsonValue | undefined) {
  const items = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split("\n");
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}

export function jsonListOf(value: JsonValue | undefined, label: string): JsonValue[] | null {
  if (isBlank(value)) return null;
  let parsed = value ?? null;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error(`${label} is not valid JSON.`);
    }
  }
  if (!Array.isArray(parsed)) throw new Error(`${label} must be a JSON list.`);
  return parsed;
}

export function fileUrlOf(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  if (!text) throw new Error("Enter a file URL.");
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(`${text} is not a URL. Use the file URL of a file upload answer.`);
  }
  if (url.protocol !== "https:" || !apiHosts.includes(url.hostname.toLowerCase())) {
    throw new Error(
      "The file URL must be the one Typeform gives in a file upload answer, which starts with https://api.typeform.com.",
    );
  }
  if (!fileUrlPattern.test(url.pathname)) {
    throw new Error(`${text} is not the address of a file from a file upload answer.`);
  }
  return url;
}

export function fileNameOf(url: URL) {
  const last = url.pathname.split("/").filter(Boolean).pop() ?? "";
  try {
    return decodeURIComponent(last) || "file";
  } catch {
    return last || "file";
  }
}
