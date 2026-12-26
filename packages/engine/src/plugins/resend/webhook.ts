import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { InstallValues } from "../contract.ts";
import { isRecord, listOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { shapeContact, shapeDomain, tagsOf, timeOf } from "./shape.ts";

export const eventPresets = [
  "all",
  "sent",
  "delivered",
  "delivery_delayed",
  "bounced",
  "complained",
  "opened",
  "clicked",
  "failed",
  "received",
  "emails",
  "contacts",
  "domains",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

const presetPatterns: Record<Exclude<EventPreset, "all" | "custom">, string[]> = {
  sent: ["email.sent"],
  delivered: ["email.delivered"],
  delivery_delayed: ["email.delivery_delayed"],
  bounced: ["email.bounced"],
  complained: ["email.complained"],
  opened: ["email.opened"],
  clicked: ["email.clicked"],
  failed: ["email.failed"],
  received: ["email.received"],
  emails: ["email.*"],
  contacts: ["contact.*"],
  domains: ["domain.*"],
};

const eventPattern = /^[a-z_]+\.(\*|[a-z_]+(\.[a-z_]+)?)$/;

const secretPrefix = "whsec_";

const toleranceSeconds = 5 * 60;

export function signingKeyOf(values: InstallValues | null | undefined) {
  const secret = (values?.signingSecret ?? "").trim();
  if (!secret) throw new Error("The plugin has no signing secret.");
  const encoded = secret.startsWith(secretPrefix) ? secret.slice(secretPrefix.length) : secret;
  try {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    if (bytes.length === 0) throw new Error("empty");
    return bytes;
  } catch {
    throw new Error(
      "The signing secret is not valid. Copy it again from the webhook's page in the Resend dashboard. It starts with whsec_.",
    );
  }
}

export async function signatureOf(key: Uint8Array<ArrayBuffer>, content: string) {
  const imported = await crypto.subtle.importKey(
    "raw",
    key,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", imported, new TextEncoder().encode(content));
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

// Resend signs with Svix: the ID, the timestamp and the raw body, joined by dots, under the
// Base64 part of the signing secret.
export async function rejectionOf(
  request: { headers: Record<string, string>; text: string },
  values: InstallValues | null | undefined,
  now = Date.now(),
) {
  const id = request.headers["svix-id"];
  const timestamp = request.headers["svix-timestamp"];
  const signatures = request.headers["svix-signature"];
  if (!id || !timestamp || !signatures) return "The request has no Svix signature headers.";
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(now / 1000 - seconds) > toleranceSeconds) {
    return "The request timestamp is too far from the current time.";
  }
  const mismatch = "The signature does not match the signing secret of this workflow.";
  let key: Uint8Array<ArrayBuffer>;
  try {
    key = signingKeyOf(values);
  } catch {
    return mismatch;
  }
  const expected = await signatureOf(key, `${id}.${timestamp}.${request.text}`);
  const matches = signatures
    .split(" ")
    .map((entry) => entry.split(","))
    .some(([version, signature]) => version === "v1" && isSame(signature ?? "", expected));
  return matches ? null : mismatch;
}

export function eventPatternsOf(preset: EventPreset, custom: JsonValue) {
  if (preset === "all") return null;
  if (preset !== "custom") return presetPatterns[preset];
  const patterns = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (patterns.length === 0) throw new Error("Enter at least one event type.");
  const invalid = patterns.find((pattern) => !eventPattern.test(pattern));
  if (invalid) {
    throw new Error(
      `${invalid} is not an event type. Use names such as email.bounced or contact.*, one per line.`,
    );
  }
  return [...new Set(patterns)];
}

export function isWanted(type: string | null, patterns: string[] | null) {
  if (!patterns) return true;
  if (!type) return false;
  return patterns.some((pattern) =>
    pattern.endsWith(".*") ? type.startsWith(pattern.slice(0, -1)) : type === pattern,
  );
}

export function eventTypeOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.type) : null;
}

function emailOf(data: JsonRecord): JsonValue {
  return {
    id: stringOf(data.email_id),
    messageId: stringOf(data.message_id),
    from: stringOf(data.from),
    to: listOf(data.to).filter((item) => typeof item === "string"),
    subject: stringOf(data.subject),
    createdAt: timeOf(data.created_at),
    broadcastId: stringOf(data.broadcast_id),
    templateId: stringOf(data.template_id),
    tags: tagsOf(data.tags),
  };
}

function bounceOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    type: stringOf(value.type),
    subType: stringOf(value.subType),
    message: stringOf(value.message),
    diagnosticCode: listOf(value.diagnosticCode).map((item) => textOf(item)),
  };
}

function clickOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    link: stringOf(value.link),
    clickedAt: timeOf(value.timestamp),
    ipAddress: stringOf(value.ipAddress),
    userAgent: stringOf(value.userAgent),
  };
}

function reasonOf(data: JsonRecord) {
  if (isRecord(data.failed)) return stringOf(data.failed.reason);
  if (isRecord(data.suppressed)) return stringOf(data.suppressed.message);
  return null;
}

function contactOf(data: JsonRecord): JsonValue {
  return {
    ...shapeContact(data),
    updatedAt: timeOf(data.updated_at),
    segmentIds: listOf(data.segment_ids).filter((item) => typeof item === "string"),
  };
}

export function eventPayloadOf(body: JsonValue, id: string | undefined): JsonValue {
  const type = eventTypeOf(body);
  if (!isRecord(body) || !type) throw new Error("The request is not a Resend event.");
  const data = isRecord(body.data) ? body.data : {};
  const kind = type.split(".")[0] ?? "";
  return {
    type,
    id: id ?? null,
    createdAt: timeOf(body.created_at),
    email: kind === "email" ? emailOf(data) : null,
    bounce: bounceOf(data.bounce),
    click: clickOf(data.click),
    reason: reasonOf(data),
    contact: kind === "contact" ? contactOf(data) : null,
    domain: kind === "domain" ? shapeDomain(data) : null,
    event: body,
  };
}
