import type { ByteReader } from "./byte-reader.ts";
import { utf8Bytes, utf8Text } from "./byte-reader.ts";

export type ImapValue = null | string | Uint8Array | ImapValue[];

export type ImapStatus = "OK" | "NO" | "BAD" | "BYE" | "PREAUTH";

export type ImapResponse =
  | { kind: "tagged"; tag: string; status: ImapStatus; code: ImapValue[] | null; text: string }
  | { kind: "status"; status: ImapStatus; code: ImapValue[] | null; text: string }
  | { kind: "data"; values: ImapValue[] }
  | { kind: "continuation"; text: string };

export type RawResponse = { lines: string[]; literals: Uint8Array[] };

export type CommandPart = string | { literal: Uint8Array };

type Cursor = { raw: RawResponse; line: number; pos: number; literal: number };

const statuses = new Set<string>(["OK", "NO", "BAD", "BYE", "PREAUTH"]);
const literalMarker = /\{(\d+)\+?\}$/;
const statusLine = /^\S+ (OK|NO|BAD|BYE|PREAUTH)\b/i;

export async function readRawResponse(reader: ByteReader): Promise<RawResponse> {
  const lines: string[] = [];
  const literals: Uint8Array[] = [];
  for (;;) {
    const line = utf8Text(await reader.line());
    lines.push(line);
    const isFreeText = lines.length === 1 && (line.startsWith("+") || statusLine.test(line));
    const marker = isFreeText ? null : line.match(literalMarker);
    if (!marker) return { lines, literals };
    literals.push(await reader.bytes(Number(marker[1])));
  }
}

function currentLine(cursor: Cursor) {
  return cursor.raw.lines[cursor.line] ?? "";
}

function peek(cursor: Cursor) {
  return currentLine(cursor)[cursor.pos];
}

function skipSpaces(cursor: Cursor) {
  while (peek(cursor) === " ") cursor.pos++;
}

function readQuoted(cursor: Cursor) {
  const line = currentLine(cursor);
  let out = "";
  cursor.pos++;
  while (cursor.pos < line.length) {
    const char = line[cursor.pos++];
    if (char === '"') return out;
    if (char === "\\" && cursor.pos < line.length) out += line[cursor.pos++];
    else out += char;
  }
  return out;
}

function readAtom(cursor: Cursor) {
  const line = currentLine(cursor);
  const begin = cursor.pos;
  let depth = 0;
  while (cursor.pos < line.length) {
    const char = line[cursor.pos];
    if (char === "[") depth++;
    else if (char === "]") {
      if (depth === 0) break;
      depth--;
    } else if (depth === 0 && (char === " " || char === "(" || char === ")")) break;
    cursor.pos++;
  }
  if (cursor.pos === begin) {
    cursor.pos++;
    return line[begin] ?? "";
  }
  const atom = line.slice(begin, cursor.pos);
  return atom.toUpperCase() === "NIL" ? null : atom;
}

function readValue(cursor: Cursor): ImapValue {
  const char = peek(cursor);
  if (char === "(") {
    cursor.pos++;
    return readList(cursor, ")");
  }
  if (char === '"') return readQuoted(cursor);
  if (char === "{") {
    const rest = currentLine(cursor).slice(cursor.pos);
    if (/^\{\d+\+?\}$/.test(rest) && cursor.line < cursor.raw.lines.length - 1) {
      cursor.line++;
      cursor.pos = 0;
      return cursor.raw.literals[cursor.literal++] ?? new Uint8Array();
    }
  }
  return readAtom(cursor);
}

function readList(cursor: Cursor, close: ")" | "]" | null): ImapValue[] {
  const values: ImapValue[] = [];
  for (;;) {
    skipSpaces(cursor);
    const char = peek(cursor);
    if (char === undefined) return values;
    if (char === close) {
      cursor.pos++;
      return values;
    }
    if (char === ")" || char === "]") {
      cursor.pos++;
      continue;
    }
    values.push(readValue(cursor));
  }
}

function statusTail(cursor: Cursor) {
  skipSpaces(cursor);
  let code: ImapValue[] | null = null;
  if (peek(cursor) === "[") {
    cursor.pos++;
    code = readList(cursor, "]");
  }
  return { code, text: currentLine(cursor).slice(cursor.pos).trim() };
}

export function parseResponse(raw: RawResponse): ImapResponse {
  const first = raw.lines[0] ?? "";
  if (first.startsWith("+")) return { kind: "continuation", text: first.slice(1).trim() };
  const space = first.indexOf(" ");
  const tag = space < 0 ? first : first.slice(0, space);
  const cursor: Cursor = { raw, line: 0, pos: space < 0 ? first.length : space + 1, literal: 0 };
  const word =
    first
      .slice(cursor.pos)
      .match(/^[^\s[(]+/)?.[0]
      ?.toUpperCase() ?? "";
  if (tag === "*") {
    if (!statuses.has(word)) return { kind: "data", values: readList(cursor, null) };
    cursor.pos += word.length;
    return { kind: "status", status: word as ImapStatus, ...statusTail(cursor) };
  }
  if (word !== "OK" && word !== "NO" && word !== "BAD") {
    return { kind: "tagged", tag, status: "BAD", code: null, text: first.slice(cursor.pos) };
  }
  cursor.pos += word.length;
  return { kind: "tagged", tag, status: word, ...statusTail(cursor) };
}

export function textOfValue(value: ImapValue | undefined): string {
  if (typeof value === "string") return value;
  if (value instanceof Uint8Array) return utf8Text(value);
  return "";
}

export function bytesOfValue(value: ImapValue | undefined): Uint8Array | null {
  if (value instanceof Uint8Array) return value;
  if (typeof value === "string") return utf8Bytes(value);
  return null;
}

export function listOfValue(value: ImapValue | undefined): ImapValue[] {
  return Array.isArray(value) ? value : [];
}

export function numberOfValue(value: ImapValue | undefined): number | null {
  const text = textOfValue(value);
  if (!/^\d+$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function quoted(value: string) {
  return `"${value.replace(/[\\"]/g, "\\$&")}"`;
}

export function isQuotable(value: string) {
  return /^[\x20-\x7e]*$/.test(value);
}

export function astring(value: string): CommandPart {
  return isQuotable(value) ? quoted(value) : { literal: utf8Bytes(value) };
}

export function compressUids(uids: number[]) {
  const sorted = [...new Set(uids)].sort((left, right) => left - right);
  const ranges: string[] = [];
  let index = 0;
  while (index < sorted.length) {
    const first = sorted[index] as number;
    let last = first;
    while (sorted[index + 1] === last + 1) {
      index++;
      last++;
    }
    ranges.push(first === last ? `${first}` : `${first}:${last}`);
    index++;
  }
  return ranges.join(",");
}

export function expandUidSet(set: string, maxCount: number): number[] | null {
  const out: number[] = [];
  for (const range of set.split(",")) {
    const match = range.match(/^(\d+)(?::(\d+))?$/);
    if (!match) return null;
    const from = Number(match[1]);
    const to = Number(match[2] ?? match[1]);
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    if (out.length + high - low + 1 > maxCount) return null;
    for (let uid = low; uid <= high; uid++) out.push(uid);
  }
  return out;
}
