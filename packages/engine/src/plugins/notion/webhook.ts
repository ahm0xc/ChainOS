import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { InstallValues } from "../contract.ts";
import { isRecord, stringOf } from "./api.ts";
import { idOf, isBlank } from "./input.ts";

export const eventPresets = [
  "all",
  "pages",
  "page_created",
  "page_changed",
  "data_sources",
  "databases",
  "comments",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

const presetPatterns: Record<Exclude<EventPreset, "all" | "custom">, string[]> = {
  pages: ["page.*"],
  page_created: ["page.created"],
  page_changed: ["page.content_updated", "page.properties_updated"],
  data_sources: ["data_source.*"],
  databases: ["database.*"],
  comments: ["comment.*"],
};

const eventPattern = /^[a-z_]+(\.[a-z_*]+)+$|^[a-z_]+\.\*$/;

const signaturePrefix = "sha256=";

export const verificationEvent = "verification";

export const verificationStorageKey = "verification-token";

export const maxVerificationTokenLength = 256;

export function verificationTokenOf(installed: InstallValues | null | undefined) {
  return (installed?.verificationToken ?? "").trim() || null;
}

async function hmacHexOf(key: string, content: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", imported, encoder.encode(content));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export async function signatureOf(token: string, text: string) {
  return `${signaturePrefix}${await hmacHexOf(token, text)}`;
}

export function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export async function rejectionOf(
  request: { headers: Record<string, string>; text: string },
  token: string,
) {
  const received = request.headers["x-notion-signature"];
  if (!received) return "The request has no Notion signature.";
  const expected = await signatureOf(token, request.text);
  return isSame(received, expected)
    ? null
    : "The signature does not match the verification token in the Notion webhook plugin.";
}

export function verificationOf(body: JsonValue) {
  if (!isRecord(body) || body.type !== undefined) return null;
  return stringOf(body.verification_token);
}

export function eventPatternsOf(preset: EventPreset, custom: JsonValue) {
  if (preset === "all") return ["*"];
  if (preset !== "custom") return presetPatterns[preset];
  const names = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) throw new Error("Enter at least one event.");
  const invalid = names.find((name) => !eventPattern.test(name));
  if (invalid) {
    throw new Error(
      `${invalid} is not a Notion event. Use names such as page.created or comment.*, one per line.`,
    );
  }
  return [...new Set(names)];
}

export function isWantedEvent(type: string | null, patterns: string[]) {
  if (!type) return false;
  return patterns.some((pattern) => {
    if (pattern === "*") return true;
    if (pattern.endsWith(".*")) return type.startsWith(pattern.slice(0, -1));
    return type === pattern;
  });
}

export function containerIdOf(value: JsonValue) {
  return isBlank(value) ? null : idOf(value, "database");
}

function compact(id: JsonValue | undefined) {
  return typeof id === "string" ? id.replace(/-/g, "").toLowerCase() : null;
}

// A page event names its database in data.parent, where id is the database and
// data_source_id the data source. A database or data source event names it as the entity.
export function isInContainer(body: JsonValue, containerId: string | null) {
  if (!containerId) return true;
  if (!isRecord(body)) return false;
  const wanted = compact(containerId);
  const entity = isRecord(body.entity) ? body.entity : null;
  const data = isRecord(body.data) ? body.data : null;
  const parent = data && isRecord(data.parent) ? data.parent : null;
  const candidates = [
    entity && (entity.type === "database" || entity.type === "data_source") ? entity.id : null,
    parent?.id,
    parent?.data_source_id,
    parent?.database_id,
  ];
  return candidates.some((candidate) => compact(candidate ?? undefined) === wanted);
}

export function eventPayloadOf(body: JsonValue): JsonValue {
  if (!isRecord(body)) throw new Error("The request is not a Notion event.");
  const entity = isRecord(body.entity) ? body.entity : null;
  return {
    event: stringOf(body.type),
    id: stringOf(body.id),
    timestamp: stringOf(body.timestamp),
    entityId: entity ? stringOf(entity.id) : null,
    entityType: entity ? stringOf(entity.type) : null,
    workspaceId: stringOf(body.workspace_id),
    workspaceName: stringOf(body.workspace_name),
    subscriptionId: stringOf(body.subscription_id),
    authors: Array.isArray(body.authors) ? body.authors : [],
    attemptNumber: typeof body.attempt_number === "number" ? body.attempt_number : null,
    data: body.data ?? null,
    payload: body,
  };
}

export function isVerificationPayload(payload: JsonValue) {
  return isRecord(payload) && payload.event === verificationEvent;
}
