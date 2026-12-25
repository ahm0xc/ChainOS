import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { InstallValues } from "../contract.ts";
import { isRecord, stringOf } from "./api.ts";
import { shapeOf } from "./shape.ts";

export const eventPresets = [
  "all",
  "users",
  "sessions",
  "organizations",
  "memberships",
  "invitations",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

const presetPatterns: Record<Exclude<EventPreset, "all" | "custom">, string[]> = {
  users: ["user.*"],
  sessions: ["session.*"],
  organizations: ["organization.*"],
  memberships: ["organizationMembership.*"],
  invitations: ["organizationInvitation.*"],
};

const eventPattern = /^[A-Za-z]+\.(\*|[A-Za-z][A-Za-z_.]*)$/;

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
      "The signing secret is not valid. Copy it again from the endpoint on the Webhooks page of the Clerk dashboard. It starts with whsec_.",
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
    .map((item) => item.trim())
    .filter(Boolean);
  if (patterns.length === 0) throw new Error("Enter at least one event type.");
  const invalid = patterns.find((pattern) => !eventPattern.test(pattern));
  if (invalid) {
    throw new Error(
      `${invalid} is not an event type. Use names such as user.created or session.*, one per line.`,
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

export function eventPayloadOf(body: JsonValue, id: string | undefined): JsonValue {
  if (!isRecord(body) || !stringOf(body.type)) {
    throw new Error("The request is not a Clerk event.");
  }
  const time = typeof body.timestamp === "number" ? new Date(body.timestamp) : null;
  return {
    type: body.type ?? null,
    id: id ?? null,
    eventAt: time && !Number.isNaN(time.getTime()) ? time.toISOString() : null,
    instanceId: stringOf(body.instance_id),
    data: shapeOf(body.data ?? null),
    event: body,
  };
}
