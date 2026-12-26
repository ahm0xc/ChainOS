import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, maxListResults } from "./api.ts";
import type { FormEntry } from "./api.ts";

export const maxMediaUrls = 10;

const whatsappPrefix = /^whatsapp:/i;

const phonePattern = /^\+?[\d\s().-]+$/;

const e164Pattern = /^\+[1-9]\d{6,14}$/;

const sidKinds = {
  message: { pattern: /^(SM|MM)[0-9a-f]{32}$/i, example: "SM followed by 32 characters" },
  call: { pattern: /^CA[0-9a-f]{32}$/i, example: "CA followed by 32 characters" },
  template: { pattern: /^HX[0-9a-f]{32}$/i, example: "HX followed by 32 characters" },
} as const;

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

// A number typed with spaces, dashes or brackets is sent as digits. Anything else, such as a
// sender name, a short code or a sip: address, is sent the way it was written.
export function addressOf(text: string) {
  return phonePattern.test(text) ? text.replace(/[^\d+]/g, "") : text;
}

export function plainNumberOf(text: string) {
  return addressOf(text.trim().replace(whatsappPrefix, "").trim());
}

// Message filters keep the whatsapp: prefix, which is how Twilio stores those addresses.
export function filterAddressOf(text: string) {
  return whatsappPrefix.test(text.trim()) ? `whatsapp:${plainNumberOf(text)}` : addressOf(text);
}

export function phoneOf(value: JsonValue | undefined, label: string) {
  return addressOf(requiredText(value, label));
}

export function whatsappOf(value: JsonValue | undefined, label: string) {
  const text = requiredText(value, label);
  const number = plainNumberOf(text);
  if (!e164Pattern.test(number)) {
    throw new Error(
      `${text} is not a WhatsApp number. Use the full number with its country code, such as +14155550123.`,
    );
  }
  return `whatsapp:${number}`;
}

export function isMessagingService(text: string) {
  return /^MG[0-9a-f]{32}$/i.test(text);
}

// The From field takes a number or sender name, or the SID of a Messaging Service that picks one.
export function senderOf(value: JsonValue | undefined, whatsapp = false): FormEntry {
  const text = requiredText(value, "who the message is from");
  if (isMessagingService(text)) return ["MessagingServiceSid", text];
  return ["From", whatsapp ? whatsappOf(text, "who the message is from") : addressOf(text)];
}

export function sidOf(value: JsonValue | undefined, kind: keyof typeof sidKinds) {
  const text = requiredText(value, `a ${kind} SID`);
  if (!sidKinds[kind].pattern.test(text)) {
    throw new Error(`${text} is not a Twilio ${kind} SID. It is ${sidKinds[kind].example}.`);
  }
  return text;
}

export function webUrlOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  if (!/^https?:\/\/\S+$/i.test(text) || !URL.canParse(text)) {
    throw new Error(`${label} must be a full address that starts with https:// or http://.`);
  }
  return text;
}

export function mediaUrlsOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[\n,]/);
  const urls = [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
  if (urls.length > maxMediaUrls) {
    throw new Error(`A message takes at most ${maxMediaUrls} media files.`);
  }
  return urls.map((url) => webUrlOf(url, "Each media URL") ?? url);
}

export function limitOf(value: JsonValue | undefined, fallback: number) {
  if (isBlank(value)) return fallback;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < 1 || number > maxListResults) {
    throw new Error(`Most results must be a whole number from 1 to ${maxListResults}.`);
  }
  return number;
}

export function wholeNumberOf(
  value: JsonValue | undefined,
  label: string,
  range: { min: number; max: number },
) {
  if (isBlank(value)) return null;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < range.min || number > range.max) {
    throw new Error(`${label} must be a whole number from ${range.min} to ${range.max}.`);
  }
  return number;
}

export function dayOf(value: JsonValue | undefined, label: string) {
  const text = optionalText(value);
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const time = Date.parse(text);
  if (Number.isNaN(time)) {
    throw new Error(`${label} is not a date. Use a format like 2026-12-31.`);
  }
  return new Date(time).toISOString().slice(0, 10);
}

// Template variables are sent as one JSON object of text values, keyed by the placeholder
// number or name in the template.
export function variablesOf(value: JsonValue | undefined) {
  if (isBlank(value)) return null;
  let parsed: JsonValue | undefined = value;
  if (typeof value === "string") {
    try {
      parsed = JSON.parse(value) as JsonValue;
    } catch {
      throw new Error('Template variables must be JSON, such as { "1": "Ada" }.');
    }
  }
  if (!isRecord(parsed)) {
    throw new Error('Template variables must be a JSON object, such as { "1": "Ada" }.');
  }
  const entries = Object.entries(parsed).map(([key, item]) => [key, textOf(item)]);
  return entries.length > 0 ? JSON.stringify(Object.fromEntries(entries)) : null;
}
