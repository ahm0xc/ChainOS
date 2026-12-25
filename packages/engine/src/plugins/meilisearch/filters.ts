import { parseTemplate, textOf } from "../../expressions.ts";
import type { Evaluate } from "../../expressions.ts";
import type { GraphNode, JsonValue } from "../../graph.ts";

type Piece = { text: string } | { value: JsonValue };

type Context = { node: GraphNode; evaluate: Evaluate };

const keywords = new Set([
  "AND",
  "OR",
  "IN",
  "NOT",
  "TO",
  "EXISTS",
  "IS",
  "NULL",
  "EMPTY",
  "CONTAINS",
  "STARTS",
  "WITH",
  "_geoRadius",
  "_geoBoundingBox",
]);

const wordPattern = /^[\p{Alphabetic}\p{N}_.-]*$/u;
const markerPattern = /\uE000(\d+)\uE000/;

function escaped(value: string, quote: string) {
  return value.replaceAll("\\", "\\\\").replaceAll(quote, `\\${quote}`);
}

function bareValueOf(value: JsonValue) {
  const text = textOf(value);
  const word = text.trim();
  return wordPattern.test(word) && !keywords.has(word) ? text : `"${escaped(text, '"')}"`;
}

function quoteAfter(text: string, open: string | null) {
  let quote = open;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quote && char === "\\") index++;
    else if (char === quote) quote = null;
    else if (!quote && (char === '"' || char === "'")) quote = char;
  }
  return quote;
}

function isOneValue(pieces: Piece[]) {
  const written = pieces.filter((piece) => "value" in piece || piece.text.trim());
  return written.length === 1 && "value" in written[0]!;
}

// A value from an expression stays one Meilisearch value, so it cannot add conditions of its own.
// A value that is the whole filter is the author asking for a filter from data, and is left alone.
function filterTextOf(pieces: Piece[]) {
  if (isOneValue(pieces)) {
    const only = pieces.find((piece) => "value" in piece)!;
    return (only as { value: JsonValue }).value;
  }
  let output = "";
  let quote: string | null = null;
  for (const piece of pieces) {
    if ("text" in piece) {
      output += piece.text;
      quote = quoteAfter(piece.text, quote);
    } else if (quote) {
      output += escaped(textOf(piece.value), quote);
    } else if (Array.isArray(piece.value)) {
      const items = piece.value.map(bareValueOf).join(", ");
      output += output.trimEnd().endsWith("[") ? items : `[${items}]`;
    } else {
      output += bareValueOf(piece.value);
    }
  }
  return output;
}

function plainTextOf(pieces: Piece[]) {
  return pieces.map((piece) => ("text" in piece ? piece.text : textOf(piece.value))).join("");
}

async function piecesOf(source: string, evaluate: Evaluate) {
  const pieces: Piece[] = [];
  for (const part of parseTemplate(source)) {
    pieces.push(
      part.kind === "text" ? { text: part.value } : { value: await evaluate(part.value) },
    );
  }
  return pieces;
}

// Reads a JSON template with each expression inside a string kept apart from the text around it,
// and each one outside a string written in as it is, the way the engine fills JSON fields.
async function markedJsonOf(source: string, evaluate: Evaluate) {
  const values: JsonValue[] = [];
  let text = "";
  let isQuoted = false;
  for (const part of parseTemplate(source)) {
    if (part.kind === "expression") {
      const value = await evaluate(part.value);
      if (!isQuoted) text += textOf(value);
      else text += `\\uE000${values.push(value) - 1}\\uE000`;
      continue;
    }
    text += part.value;
    for (let index = 0; index < part.value.length; index++) {
      if (part.value[index] === '"') isQuoted = !isQuoted;
      else if (isQuoted && part.value[index] === "\\") index++;
    }
  }
  let tree: JsonValue;
  try {
    tree = JSON.parse(text) as JsonValue;
  } catch {
    throw new Error("The JSON is not valid. Check for a missing quote, comma or bracket.");
  }
  const piecesIn = async (marked: string) =>
    marked
      .split(markerPattern)
      .map((piece, index): Piece =>
        index % 2 ? { value: values[Number(piece)]! } : { text: piece },
      )
      .filter((piece) => "value" in piece || piece.text);
  return { tree, reader: { piecesIn, plainOf: plainTextOf } };
}

type Reader = {
  piecesIn: (text: string) => Promise<Piece[]>;
  plainOf: (pieces: Piece[]) => JsonValue;
};

async function filledTree(tree: JsonValue, reader: Reader, isFilter: boolean): Promise<JsonValue> {
  if (typeof tree === "string") {
    const pieces = await reader.piecesIn(tree);
    if (!pieces.some((piece) => "value" in piece)) return tree;
    return isFilter ? filterTextOf(pieces) : reader.plainOf(pieces);
  }
  if (Array.isArray(tree)) {
    const items: JsonValue[] = [];
    for (const item of tree) items.push(await filledTree(item, reader, isFilter));
    return items;
  }
  if (!tree || typeof tree !== "object") return tree;
  const entries: [string, JsonValue][] = [];
  for (const [key, inner] of Object.entries(tree)) {
    entries.push([
      plainTextOf(await reader.piecesIn(key)),
      await filledTree(inner, reader, isFilter || key === "filter"),
    ]);
  }
  return Object.fromEntries(entries);
}

async function safeValueOf(
  context: Context,
  name: string,
  resolved: JsonValue,
  field: { isFilter: boolean; isJson: (source: string) => boolean },
) {
  const source = context.node.config[name];
  if (source === undefined) return resolved;
  if (typeof source !== "string") {
    const reader: Reader = {
      piecesIn: (text) => piecesOf(text, context.evaluate),
      plainOf: (pieces) =>
        pieces.length === 1 && "value" in pieces[0]! ? pieces[0].value : plainTextOf(pieces),
    };
    return filledTree(source, reader, field.isFilter);
  }
  const parts = parseTemplate(source);
  const pieces = parts.map((part) =>
    part.kind === "text" ? { text: part.value } : { value: null },
  );
  if (!parts.some((part) => part.kind === "expression") || isOneValue(pieces)) return resolved;
  if (field.isJson(source)) {
    const { tree, reader } = await markedJsonOf(source, context.evaluate);
    return filledTree(tree, reader, field.isFilter);
  }
  return filterTextOf(await piecesOf(source, context.evaluate));
}

export function safeFilter(context: Context, name: string, resolved: JsonValue) {
  return safeValueOf(context, name, resolved, {
    isFilter: true,
    isJson: (source) => source.trim().startsWith("["),
  });
}

export function safeJsonFilters(context: Context, name: string, resolved: JsonValue) {
  return safeValueOf(context, name, resolved, { isFilter: false, isJson: () => true });
}
