import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { namesOf, optionalText } from "./input.ts";
import { shapeEvent } from "./shape.ts";

export const eventPresets = [
  "all",
  "delivered",
  "bounce",
  "open",
  "click",
  "spamreport",
  "unsubscribe",
  "dropped",
  "deferred",
  "processed",
  "problems",
  "engagement",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

export const webhookModes = ["auto", "manual"] as const;

export const signatureHeader = "x-twilio-email-event-webhook-signature";

export const timestampHeader = "x-twilio-email-event-webhook-timestamp";

// The name SendGrid gives an event in a delivery, and the setting that turns it on for a webhook.
const settingNames: Record<string, string> = {
  processed: "processed",
  dropped: "dropped",
  delivered: "delivered",
  deferred: "deferred",
  bounce: "bounce",
  open: "open",
  click: "click",
  spamreport: "spam_report",
  unsubscribe: "unsubscribe",
  group_unsubscribe: "group_unsubscribe",
  group_resubscribe: "group_resubscribe",
};

const eventNames = Object.keys(settingNames);

const presetEvents: Record<Exclude<EventPreset, "all" | "custom">, string[]> = {
  delivered: ["delivered"],
  bounce: ["bounce"],
  open: ["open"],
  click: ["click"],
  spamreport: ["spamreport"],
  unsubscribe: ["unsubscribe", "group_unsubscribe"],
  dropped: ["dropped"],
  deferred: ["deferred"],
  processed: ["processed"],
  problems: ["bounce", "dropped", "spamreport"],
  engagement: ["open", "click"],
};

const aliases: Record<string, string> = {
  bounced: "bounce",
  opened: "open",
  clicked: "click",
  spam_report: "spamreport",
  "spam report": "spamreport",
  unsubscribed: "unsubscribe",
};

export function wantedEventsOf(preset: EventPreset, custom: JsonValue) {
  if (preset === "all") return eventNames;
  if (preset !== "custom") return presetEvents[preset];
  const names = namesOf(custom).map((name) => {
    const lower = name.toLowerCase();
    return aliases[lower] ?? lower;
  });
  if (names.length === 0) throw new Error("Enter at least one event.");
  const invalid = names.find((name) => !eventNames.includes(name));
  if (invalid) {
    throw new Error(
      `${invalid} is not a SendGrid event. Use names such as delivered, bounce or open, one per line.`,
    );
  }
  return [...new Set(names)];
}

export function webhookSettingsOf(events: string[]): JsonRecord {
  return Object.fromEntries(eventNames.map((name) => [settingNames[name]!, events.includes(name)]));
}

export function verificationKeyOf(value: JsonValue | undefined) {
  const text = optionalText(value);
  if (!text) return null;
  return text.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, "").replace(/\s+/g, "") || null;
}

function bytesOfBase64(text: string) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function fixedOf(integer: Uint8Array, length: number) {
  let start = 0;
  while (start < integer.length - 1 && integer[start] === 0) start++;
  const trimmed = integer.subarray(start);
  if (trimmed.length > length) return null;
  const fixed = new Uint8Array(length);
  fixed.set(trimmed, length - trimmed.length);
  return fixed;
}

// SendGrid signs with ECDSA and sends the signature as an ASN.1 sequence of r and s. Web Crypto
// wants the two numbers side by side, 32 bytes each.
function rawSignatureOf(der: Uint8Array) {
  if (der[0] !== 0x30) return null;
  let offset = der[1]! & 0x80 ? 2 + (der[1]! & 0x7f) : 2;
  const numbers: Uint8Array[] = [];
  for (let count = 0; count < 2; count++) {
    if (der[offset] !== 0x02) return null;
    const length = der[offset + 1];
    if (length === undefined || length > 33 || offset + 2 + length > der.length) return null;
    const fixed = fixedOf(der.subarray(offset + 2, offset + 2 + length), 32);
    if (!fixed) return null;
    numbers.push(fixed);
    offset += 2 + length;
  }
  const raw = new Uint8Array(64);
  raw.set(numbers[0]!, 0);
  raw.set(numbers[1]!, 32);
  return raw;
}

async function isSigned(publicKey: string, signature: string, signed: string) {
  try {
    const raw = rawSignatureOf(bytesOfBase64(signature));
    if (!raw) return false;
    const key = await crypto.subtle.importKey(
      "spki",
      bytesOfBase64(publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      raw,
      new TextEncoder().encode(signed),
    );
  } catch {
    return false;
  }
}

export async function rejectionOf(
  request: { headers: Record<string, string>; text: string },
  publicKey: string,
) {
  const signature = request.headers[signatureHeader]?.trim();
  const timestamp = request.headers[timestampHeader]?.trim();
  if (!signature || !timestamp) {
    return "The request has no SendGrid signature. Turn on Signature Verification for the webhook in SendGrid.";
  }
  return (await isSigned(publicKey, signature, `${timestamp}${request.text}`))
    ? null
    : "The signature does not match the verification key of the webhook.";
}

function hasCategory(event: JsonRecord, wanted: string[]) {
  if (wanted.length === 0) return true;
  const categories = (
    typeof event.category === "string" ? [event.category] : listOf(event.category)
  ).map((category) => textOf(category).toLowerCase());
  return wanted.some((category) => categories.includes(category));
}

export function wantedOf(body: JsonValue, events: string[], category: JsonValue) {
  const categories = namesOf(category).map((name) => name.toLowerCase());
  return listOf(body)
    .filter(isRecord)
    .filter((event) => events.includes(stringOf(event.event) ?? ""))
    .filter((event) => hasCategory(event, categories));
}

// SendGrid posts events in batches, so one delivery can carry several. The first one is laid out
// at the top for the common case of one event, and all of them are under events.
export function eventPayloadOf(wanted: JsonRecord[]): JsonValue {
  const events = wanted.map(shapeEvent);
  return { ...events[0], count: events.length, events };
}

export function dedupeKeyOf(wanted: JsonRecord[]) {
  const first = stringOf(wanted[0]?.sg_event_id);
  const last = stringOf(wanted[wanted.length - 1]?.sg_event_id);
  return first && last ? `${first}:${last}:${wanted.length}` : undefined;
}
