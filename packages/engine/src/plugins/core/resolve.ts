import { parseTemplate, resolveDeep, resolveTemplate, textOf } from "../../expressions.ts";
import type { Evaluate, TemplatePart } from "../../expressions.ts";
import { defaultHandle } from "../../graph.ts";
import type { JsonValue } from "../../graph.ts";
import type { NodeResult, Pair } from "../contract.ts";

export function done(output: JsonValue, handle: string = defaultHandle): NodeResult {
  return { output, handles: [handle] };
}

export async function resolveText(source: string, evaluate: Evaluate) {
  return textOf(await resolveTemplate(source, evaluate));
}

export async function resolvePairs(pairs: Pair[], evaluate: Evaluate) {
  const resolved: Record<string, string> = {};
  for (const pair of pairs) {
    const key = (await resolveText(pair.key, evaluate)).trim();
    if (!key) continue;
    resolved[key] = await resolveText(pair.value, evaluate);
  }
  return resolved;
}

// A value inside quotes is escaped as part of that string. A value outside quotes becomes JSON.
async function fillJson(parts: TemplatePart[], evaluate: Evaluate) {
  let output = "";
  let isQuoted = false;
  for (const part of parts) {
    if (part.kind === "expression") {
      const value = await evaluate(part.value);
      output += isQuoted ? JSON.stringify(textOf(value)).slice(1, -1) : JSON.stringify(value);
      continue;
    }
    output += part.value;
    for (let index = 0; index < part.value.length; index++) {
      if (part.value[index] === '"') isQuoted = !isQuoted;
      else if (isQuoted && part.value[index] === "\\") index++;
    }
  }
  return output;
}

export async function resolveJsonText(source: string, evaluate: Evaluate): Promise<JsonValue> {
  const text = source.trim();
  if (!text) return {};
  let parsed: JsonValue | undefined;
  try {
    parsed = JSON.parse(text) as JsonValue;
  } catch {
    parsed = undefined;
  }
  if (parsed !== undefined) {
    return resolveDeep(parsed, evaluate);
  }
  const parts = parseTemplate(text);
  const [only] = parts;
  if (parts.length === 1 && only?.kind === "expression") return evaluate(only.value);
  const encoded = await fillJson(parts, evaluate);
  try {
    return JSON.parse(encoded) as JsonValue;
  } catch {
    throw new Error("The JSON is not valid. Check for a missing quote, comma or bracket.");
  }
}

export function truthy(value: JsonValue) {
  if (typeof value === "string") {
    const text = value.trim().toLowerCase();
    return (
      text !== "" && text !== "false" && text !== "0" && text !== "null" && text !== "undefined"
    );
  }
  return Boolean(value);
}

export function matches(left: JsonValue, right: JsonValue) {
  const primitive = (value: JsonValue) => value === null || typeof value !== "object";
  if (primitive(left) && primitive(right)) return String(left) === String(right);
  return JSON.stringify(left) === JSON.stringify(right);
}
