import { parseTemplate, textOf } from "../expressions.ts";
import type { Evaluate, TemplatePart } from "../expressions.ts";
import type { JsonValue } from "../graph.ts";

// Lists are split on the separators the author typed, before expressions are filled in, so a value
// from outside stays inside the one item it was put in.
export function splitParts(parts: TemplatePart[], separator: RegExp) {
  const items: TemplatePart[][] = [[]];
  for (const part of parts) {
    if (part.kind === "expression") {
      items.at(-1)!.push(part);
      continue;
    }
    part.value.split(separator).forEach((value, index) => {
      if (index > 0) items.push([]);
      if (value) items.at(-1)!.push({ kind: "text", value });
    });
  }
  return items;
}

export function isOneExpression(parts: TemplatePart[]) {
  const written = parts.filter((part) => part.kind === "expression" || part.value.trim());
  return written.length === 1 && written[0]!.kind === "expression";
}

export async function filledTextOf(parts: TemplatePart[], evaluate: Evaluate) {
  let text = "";
  for (const part of parts) {
    text += part.kind === "text" ? part.value : textOf(await evaluate(part.value));
  }
  return text;
}

export async function textOfParts(parts: TemplatePart[], evaluate: Evaluate) {
  return (await filledTextOf(parts, evaluate)).trim();
}

// Null when there is nothing to split apart: the field has no expression, or it is one expression
// and nothing else, which hands the whole list to that value.
export function writtenPartsOf(source: JsonValue | undefined) {
  if (typeof source !== "string") return null;
  const parts = parseTemplate(source);
  if (!parts.some((part) => part.kind === "expression") || isOneExpression(parts)) return null;
  return parts;
}
