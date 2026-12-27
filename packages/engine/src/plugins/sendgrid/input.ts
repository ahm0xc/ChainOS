import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { Pair, PluginFiles } from "../contract.ts";
import { isFileValue, megabytesOf } from "../files.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export type Address = { email: string; name?: string };

export const maxCategories = 10;

export const maxScheduleHours = 72;

const emailPattern = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const templatePattern = /^d-[0-9a-f]{32}$/i;

const customFieldIdPattern = /^[a-z]\d+_[A-Z]$/;

const requestOverheadBytes = 16 * 1024;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalText(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requiredText(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) throw new Error(`Enter ${label}.`);
  return text;
}

export function isEmail(text: string) {
  return emailPattern.test(text);
}

export function isUuid(text: string) {
  return uuidPattern.test(text);
}

export function isCustomFieldId(text: string) {
  return customFieldIdPattern.test(text);
}

export function emailOf(value: JsonValue | undefined, label: string) {
  const text = requiredText(value, label).toLowerCase();
  if (!isEmail(text)) {
    throw new Error(`${text} is not an email address. Use one such as ada@example.com.`);
  }
  return text;
}

// Splits on commas, semicolons and line breaks, but not inside quotes or angle brackets, so
// "Lovelace, Ada" <ada@example.com> stays one address.
function partsOf(text: string) {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  let bracketed = false;
  for (const character of text) {
    if (character === '"') quoted = !quoted;
    if (!quoted && character === "<") bracketed = true;
    if (!quoted && character === ">") bracketed = false;
    if (!quoted && !bracketed && /[,;\n]/.test(character)) {
      parts.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  return [...parts, current].map((part) => part.trim()).filter(Boolean);
}

function addressOfText(text: string, label: string): Address {
  const named = /^(.*)<([^<>]+)>$/.exec(text);
  const email = (named ? named[2]! : text).trim();
  if (!isEmail(email)) {
    throw new Error(
      `${text} in ${label} is not an email address. Use ada@example.com or Ada <ada@example.com>.`,
    );
  }
  const name = named
    ? named[1]!
        .trim()
        .replace(/^"(.*)"$/, "$1")
        .trim()
    : "";
  return name ? { email, name } : { email };
}

function addressOfItem(item: JsonValue, label: string): Address[] {
  if (isBlank(item)) return [];
  if (isRecord(item)) {
    const email = optionalText(item.email) ?? optionalText(item.address);
    if (!email) throw new Error(`An entry in ${label} has no email.`);
    const name = optionalText(item.name);
    return [{ ...addressOfText(email, label), ...(name ? { name } : {}) }];
  }
  return partsOf(textOf(item)).map((part) => addressOfText(part, label));
}

export function addressesOf(value: JsonValue | undefined, label: string): Address[] {
  const items = Array.isArray(value) ? value : [value ?? null];
  const seen = new Set<string>();
  return items
    .flatMap((item) => addressOfItem(item, label))
    .filter((address) => {
      const key = address.email.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function addressOf(value: JsonValue | undefined, label: string): Address | null {
  const addresses = addressesOf(value, label);
  if (addresses.length > 1) throw new Error(`${label} takes one address.`);
  return addresses[0] ?? null;
}

export function namesOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,]/);
  return [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
}

export function categoriesOf(value: JsonValue | undefined) {
  const categories = namesOf(value);
  if (categories.length > maxCategories) {
    throw new Error(`SendGrid takes at most ${maxCategories} categories on an email.`);
  }
  return categories;
}

export function templateIdOf(value: JsonValue | undefined) {
  const id = requiredText(value, "a template ID");
  if (!templatePattern.test(id)) {
    throw new Error(
      `${id} is not a dynamic template ID. It starts with d- and List Templates shows it.`,
    );
  }
  return id;
}

export function idOf(value: JsonValue | undefined, kind: string) {
  const id = requiredText(value, `a ${kind} ID`);
  if (!isUuid(id)) {
    throw new Error(
      `${id} is not a ${kind} ID. It looks like 3f2b1c9e-8a4d-4e5f-9b6a-1c2d3e4f5a6b.`,
    );
  }
  return id.toLowerCase();
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function groupIdOf(value: JsonValue | undefined) {
  if (isBlank(value)) return null;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1) {
    throw new Error("Unsubscribe group must be the number of the group, such as 12345.");
  }
  return number;
}

// SendGrid takes the send time as Unix seconds and holds an email for at most 72 hours.
export function sendAtOf(value: JsonValue | undefined, now: number) {
  const text = optionalText(value);
  if (!text) return null;
  const time = /^\d{10}$/.test(text) ? Number(text) * 1000 : Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error("Send at is not a time. Use a format like 2026-12-31T09:00:00Z.");
  }
  if (time - now > maxScheduleHours * 60 * 60 * 1000) {
    throw new Error(
      `SendGrid can hold an email for at most ${maxScheduleHours} hours. Use a Wait node for a later time.`,
    );
  }
  return Math.floor(time / 1000);
}

function jsonOf(value: JsonValue | undefined, label: string): JsonValue {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(`${label} is not valid JSON. Check for a missing quote, comma or bracket.`);
  }
}

export function objectOf(value: JsonValue | undefined, label: string): JsonRecord | null {
  if (isBlank(value)) return null;
  const parsed = jsonOf(value, label);
  if (!isRecord(parsed)) {
    throw new Error(`${label} must be a JSON object, such as { "name": "Ada" }.`);
  }
  return parsed;
}

export function customArgsOf(pairs: Pair[] | { key: string; value: JsonValue }[]) {
  const args: Record<string, string> = {};
  for (const pair of pairs) {
    const key = pair.key.trim();
    if (key) args[key] = textOf(pair.value);
  }
  return args;
}

function filesIn(value: JsonValue | undefined) {
  if (isBlank(value)) return [];
  const list = Array.isArray(value) ? value.filter((item) => !isBlank(item)) : [value ?? null];
  return list.map((item) => {
    if (!isFileValue(item)) {
      throw new Error(
        "Attachments must be files from other nodes, such as a Drive download. Pass one file or a list of files.",
      );
    }
    return item;
  });
}

function encodedBytesOf(bytes: number) {
  return Math.ceil(bytes / 3) * 4;
}

export async function attachmentsOf(
  value: JsonValue | undefined,
  files: PluginFiles,
  limits: EngineLimits,
): Promise<JsonRecord[]> {
  const found = filesIn(value);
  const total = found.reduce((sum, file) => sum + encodedBytesOf(file.size), requestOverheadBytes);
  if (total > limits.maxHttpRequestBytes) {
    throw new Error(
      `The attachments are larger than ${megabytesOf(limits.maxHttpRequestBytes)} MB once encoded, which is the most a node can send. Attach smaller files or link to them.`,
    );
  }
  const attachments: JsonRecord[] = [];
  for (const file of found) {
    const bytes = await files.bytes(file, limits.maxFileBytes);
    attachments.push({
      content: Buffer.from(bytes).toString("base64"),
      filename: file.name || "attachment",
      type: file.mimeType || "application/octet-stream",
      disposition: "attachment",
    });
  }
  return attachments;
}

export function isoOf(seconds: number) {
  return new Date(seconds * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
}
