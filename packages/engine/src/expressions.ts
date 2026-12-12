import type { JsonValue } from "./graph.ts";

export type TemplatePart = { kind: "text"; value: string } | { kind: "expression"; value: string };

const quotes = new Set(['"', "'", "`"]);

function expressionEnd(source: string, from: number) {
  let depth = 0;
  let quote: string | null = null;
  for (let index = from; index < source.length; index++) {
    const char = source[index]!;
    if (quote) {
      if (char === "\\") index++;
      else if (char === quote) quote = null;
      continue;
    }
    if (quotes.has(char)) quote = char;
    else if (char === "{") depth++;
    else if (char === "}") {
      if (depth > 0) depth--;
      else if (source[index + 1] === "}") return index;
    }
  }
  return -1;
}

export function parseTemplate(source: string): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    const open = source.indexOf("{{", cursor);
    if (open === -1) break;
    const close = expressionEnd(source, open + 2);
    if (close === -1) break;
    if (open > cursor) parts.push({ kind: "text", value: source.slice(cursor, open) });
    parts.push({ kind: "expression", value: source.slice(open + 2, close).trim() });
    cursor = close + 2;
  }
  if (cursor < source.length) parts.push({ kind: "text", value: source.slice(cursor) });
  return parts;
}

export function hasExpression(source: string) {
  return source.includes("{{") && parseTemplate(source).some((part) => part.kind === "expression");
}

export function textOf(value: JsonValue): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export type Evaluate = (expression: string) => Promise<JsonValue>;

export async function resolveTemplate(
  source: string,
  evaluate: Evaluate,
  encode: (value: JsonValue) => string = textOf,
): Promise<JsonValue> {
  if (!source.includes("{{")) return source;
  const parts = parseTemplate(source);
  if (!parts.some((part) => part.kind === "expression")) return source;
  const [only] = parts;
  if (parts.length === 1 && only?.kind === "expression" && encode === textOf) {
    return evaluate(only.value);
  }
  let output = "";
  for (const part of parts) {
    output += part.kind === "text" ? part.value : encode(await evaluate(part.value));
  }
  return output;
}

export async function resolveDeep(value: JsonValue, evaluate: Evaluate): Promise<JsonValue> {
  if (typeof value === "string") return resolveTemplate(value, evaluate);
  if (Array.isArray(value)) {
    const items: JsonValue[] = [];
    for (const item of value) items.push(await resolveDeep(item, evaluate));
    return items;
  }
  if (value && typeof value === "object") {
    const entries: [string, JsonValue][] = [];
    for (const [key, inner] of Object.entries(value)) {
      entries.push([key, await resolveDeep(inner, evaluate)]);
    }
    return Object.fromEntries(entries);
  }
  return value;
}
