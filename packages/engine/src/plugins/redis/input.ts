import { parseTemplate, textOf } from "../../expressions.ts";
import type { Evaluate } from "../../expressions.ts";
import type { GraphNode, JsonValue } from "../../graph.ts";
import { filledTextOf, splitParts } from "../template-parts.ts";

export function requireText(value: JsonValue, message: string) {
  const text = textOf(value).trim();
  if (!text) throw new Error(message);
  return text;
}

export function keyOf(value: JsonValue) {
  return requireText(value, "Enter a key.");
}

export function itemsOf(value: JsonValue, message: string) {
  const items = Array.isArray(value)
    ? value.map(textOf)
    : typeof value === "string"
      ? value.split(/\r?\n/).filter((line) => line.trim() !== "")
      : value === null
        ? []
        : [textOf(value)];
  if (items.length === 0) throw new Error(message);
  return items;
}

// Lines are split as the author typed them, before expressions are filled in, so a value from
// outside stays one item however many line breaks it holds.
export async function listItemsOf(
  context: { node: GraphNode; evaluate: Evaluate },
  name: string,
  value: JsonValue,
  message: string,
) {
  const source = context.node.config[name];
  const parts = typeof source === "string" ? parseTemplate(source) : [];
  if (typeof value !== "string" || !parts.some((part) => part.kind === "expression")) {
    return itemsOf(value, message);
  }
  const lines: string[] = [];
  if (parts.length === 1) lines.push(value);
  else {
    for (const line of splitParts(parts, /\r?\n/)) {
      lines.push(await filledTextOf(line, context.evaluate));
    }
  }
  return itemsOf(
    lines.filter((line) => line.trim() !== ""),
    message,
  );
}

export function fieldArgsOf(pairs: { key: string; value: JsonValue }[]) {
  const args = pairs.flatMap((pair) => {
    const field = pair.key.trim();
    return field ? [field, textOf(pair.value)] : [];
  });
  if (args.length === 0) throw new Error("Add at least one field.");
  return args;
}

export function wholeNumberOf(
  value: JsonValue,
  rule: { label: string; min?: number; max?: number },
) {
  const { label, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = rule;
  const text = textOf(value).trim();
  const number = Number(text);
  if (!text || !Number.isSafeInteger(number) || number < min || number > max) {
    const range =
      rule.max !== undefined
        ? ` from ${min} to ${max}`
        : rule.min !== undefined
          ? ` of ${min} or more`
          : "";
    throw new Error(`${label} must be a whole number${range}.`);
  }
  return number;
}

export function optionalNumberOf(
  value: JsonValue,
  rule: { label: string; min?: number; max?: number },
) {
  return textOf(value).trim() ? wholeNumberOf(value, rule) : null;
}

export function scoreOf(value: JsonValue) {
  const text = textOf(value).trim();
  const score = Number(text);
  if (!text || !Number.isFinite(score)) throw new Error("Score must be a number.");
  return score;
}

export function jsonOr(text: string): JsonValue {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return text;
  }
}

export function listOf(value: JsonValue) {
  return Array.isArray(value) ? value : [];
}

export function fieldsOf(value: JsonValue): { [key: string]: JsonValue } {
  const flat = listOf(value);
  return Object.fromEntries(
    Array.from({ length: flat.length / 2 }, (_, index) => [
      textOf(flat[index * 2]!),
      flat[index * 2 + 1]!,
    ]),
  );
}
