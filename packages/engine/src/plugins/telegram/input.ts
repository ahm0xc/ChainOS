import { resolveJsonSource, textOf } from "../../expressions.ts";
import type { Evaluate } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isOneExpression, splitParts, textOfParts, writtenPartsOf } from "../template-parts.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const parseModes = ["none", "HTML", "MarkdownV2"] as const;

export type ParseMode = (typeof parseModes)[number];

export const maxTextLength = 4096;
export const maxCaptionLength = 1024;

const maxCallbackDataBytes = 64;
const numericIdPattern = /^-?\d{1,19}$/;
const usernamePattern = /^@[A-Za-z]\w{3,31}$/;
const linkPattern = /^(?:https?|tg):\/\//i;
const jsonButtonsPattern = /^\[\s*[[{\]]/;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalTextOf(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requireText(value: JsonValue | undefined, message: string) {
  const text = optionalTextOf(value);
  if (!text) throw new Error(message);
  return text;
}

export function chatIdOf(value: JsonValue | undefined): number | string {
  const text = requireText(value, "Enter a chat ID.");
  if (numericIdPattern.test(text)) return Number(text);
  if (usernamePattern.test(text)) return text;
  throw new Error(
    `${text} is not a chat ID. Use a number such as 123456789 or -1001234567890, or @channelusername.`,
  );
}

export function messageIdOf(value: JsonValue | undefined) {
  const text = requireText(value, "Enter a message ID.");
  const id = Number(text);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error(`${text} is not a message ID. It is a number such as 42.`);
  }
  return id;
}

// With a parse mode the limit applies to the text left after formatting, which only Telegram knows.
export function limitedText(
  text: string,
  options: { label: string; max: number; parseMode: ParseMode },
) {
  const length = [...text].length;
  if (options.parseMode === "none" && length > options.max) {
    throw new Error(
      `The ${options.label} is ${length} characters long, and Telegram allows at most ${options.max}.`,
    );
  }
  return text;
}

export function parseModeParams(parseMode: ParseMode): JsonRecord {
  return parseMode === "none" ? {} : { parse_mode: parseMode };
}

function buttonOf(label: string, target: { url?: string; callbackData?: string }): JsonRecord {
  if (!label) throw new Error("Every button needs a label.");
  if (target.url !== undefined) {
    if (!linkPattern.test(target.url)) {
      throw new Error(`The link of the button ${label} must start with https://.`);
    }
    return { text: label, url: target.url };
  }
  const data = target.callbackData ?? "";
  const bytes = new TextEncoder().encode(data).byteLength;
  if (bytes === 0 || bytes > maxCallbackDataBytes) {
    throw new Error(
      `The data of the button ${label} must be from 1 to ${maxCallbackDataBytes} bytes long.`,
    );
  }
  return { text: label, callback_data: data };
}

function jsonButtonOf(value: JsonValue) {
  if (!isRecord(value)) {
    throw new Error(
      'Each button must be an object such as { "text": "Yes", "callback_data": "y" }.',
    );
  }
  const url = stringOf(value.url);
  const data = value.callback_data;
  return buttonOf(
    textOf(value.text ?? "").trim(),
    url !== null ? { url } : { callbackData: textOf(data ?? "") },
  );
}

function unreadableLine(line: string) {
  return new Error(`Write the button "${line}" as Label | data or Label | https://address.`);
}

function lineButtonOf(line: string) {
  const divider = line.indexOf("|");
  if (divider < 0) throw unreadableLine(line);
  const label = line.slice(0, divider).trim();
  const target = line.slice(divider + 1).trim();
  return buttonOf(label, linkPattern.test(target) ? { url: target } : { callbackData: target });
}

export async function buttonsOf(
  source: JsonValue | undefined,
  value: JsonValue,
  evaluate: Evaluate,
): Promise<JsonValue> {
  const parts = writtenPartsOf(source);
  if (!parts) return value;
  const written = String(source).trim();
  if (jsonButtonsPattern.test(written)) return resolveJsonSource(written, evaluate);
  const rows: JsonValue[] = [];
  for (const line of splitParts(parts, /\n/)) {
    const cells = splitParts(line, /\|/);
    if (cells.length === 1) {
      const text = await textOfParts(line, evaluate);
      if (!text) continue;
      if (!isOneExpression(line)) throw unreadableLine(text);
      rows.push(lineButtonOf(text));
      continue;
    }
    const [first = [], ...rest] = cells;
    const label = await textOfParts(first, evaluate);
    const targets: string[] = [];
    for (const cell of rest) targets.push(await textOfParts(cell, evaluate));
    const target = targets.join("|");
    rows.push(
      linkPattern.test(target)
        ? { text: label, url: target }
        : { text: label, callback_data: target },
    );
  }
  return rows;
}

export function keyboardOf(value: JsonValue | undefined) {
  if (isBlank(value)) return null;
  let parsed = value ?? null;
  if (typeof parsed === "string" && jsonButtonsPattern.test(parsed.trim())) {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error("Buttons is not valid JSON. Check for a missing quote, comma or bracket.");
    }
  }
  const rows = Array.isArray(parsed)
    ? parsed.map((row) => (Array.isArray(row) ? row : [row]).map(jsonButtonOf))
    : textOf(parsed)
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => [lineButtonOf(line)]);
  const filled = rows.filter((row) => row.length > 0);
  return filled.length > 0 ? { inline_keyboard: filled } : null;
}
