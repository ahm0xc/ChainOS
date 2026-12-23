import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { PluginFiles } from "../contract.ts";
import { isFileValue, megabytesOf } from "../files.ts";
import { isRecord } from "./api.ts";
import type { Upload } from "./api.ts";

type NumberRule = { label: string; min: number; max: number; integer?: boolean };

const requestOverheadBytes = 64 * 1024;
const maxDialogueVoices = 10;

const extensions: Record<string, string> = {
  mp3: "mp3",
  wav: "wav",
  opus: "opus",
  pcm: "pcm",
  ulaw: "ulaw",
  alaw: "alaw",
};

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function requireText(value: JsonValue | undefined, message: string) {
  const text = textOf(value ?? "");
  if (!text.trim()) throw new Error(message);
  return text;
}

export function idOf(value: JsonValue | undefined, label: string) {
  const id = textOf(value ?? "").trim();
  if (!id) throw new Error(`Enter a ${label}.`);
  if (/[\s/?#]/.test(id)) throw new Error(`${id} is not a valid ${label}.`);
  return id;
}

export function optionalTextOf(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function numberOptionOf(value: JsonValue | undefined, rule: NumberRule) {
  if (isBlank(value)) return null;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  const valid =
    Number.isFinite(number) &&
    number >= rule.min &&
    number <= rule.max &&
    (!rule.integer || Number.isInteger(number));
  if (!valid) {
    const kind = rule.integer ? "a whole number" : "a number";
    throw new Error(`${rule.label} must be ${kind} from ${rule.min} to ${rule.max}.`);
  }
  return number;
}

export function extensionOf(outputFormat: string) {
  return extensions[outputFormat.split("_")[0] ?? ""] ?? "mp3";
}

export function audioFileName(base: JsonValue | undefined, fallback: string, outputFormat: string) {
  const stem = (textOf(base ?? "").trim() || fallback).replace(/\.[a-z0-9]{2,5}$/i, "");
  return `${stem}.${extensionOf(outputFormat)}`;
}

export function isUrl(value: JsonValue | undefined): value is string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}

export async function audioOf(
  value: JsonValue | undefined,
  limits: EngineLimits,
  files: PluginFiles,
): Promise<Upload> {
  if (!isFileValue(value)) {
    throw new Error("The audio must be a file from another node, such as a Drive download.");
  }
  const maxBytes = limits.maxHttpRequestBytes - requestOverheadBytes;
  if (value.size > maxBytes) {
    throw new Error(
      `${value.name || "The audio"} is larger than ${megabytesOf(maxBytes)} MB, which is the most a node can send.`,
    );
  }
  const mimeType = value.mimeType || "application/octet-stream";
  return { name: value.name || "audio", mimeType, bytes: await files.bytes(value, maxBytes) };
}

function parsedListOf(value: JsonValue | undefined): JsonValue {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error("The lines are not valid JSON. Check for a missing quote, comma or bracket.");
  }
}

export function dialogueInputsOf(value: JsonValue | undefined) {
  if (isBlank(value)) throw new Error("Enter the lines of the dialogue.");
  const parsed = parsedListOf(value);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('The lines must be a list such as [{ "text": "Hi", "voiceId": "..." }].');
  }
  const inputs = parsed.map((item, index) => {
    if (!isRecord(item)) throw new Error(`Line ${index + 1} must be an object.`);
    const text = textOf(item.text ?? "").trim();
    const voiceId = textOf(item.voiceId ?? item.voice_id ?? "").trim();
    if (!text) throw new Error(`Line ${index + 1} has no text.`);
    if (!voiceId) throw new Error(`Line ${index + 1} has no voiceId.`);
    return { text, voice_id: voiceId };
  });
  if (new Set(inputs.map((input) => input.voice_id)).size > maxDialogueVoices) {
    throw new Error(`A dialogue can use at most ${maxDialogueVoices} different voices.`);
  }
  return inputs;
}
