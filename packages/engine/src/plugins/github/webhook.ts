import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import { shapeOf } from "./shape.ts";

export const eventPresets = [
  "all",
  "push",
  "pull_requests",
  "issues",
  "releases",
  "workflow_runs",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

const presetEvents: Record<Exclude<EventPreset, "all" | "custom">, string[]> = {
  push: ["push"],
  pull_requests: ["pull_request", "pull_request_review", "pull_request_review_comment"],
  issues: ["issues", "issue_comment"],
  releases: ["release"],
  workflow_runs: ["workflow_run"],
};

const eventPattern = /^[a-z][a-z_]*$/;

const signaturePrefix = "sha256=";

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

// parse cannot read what enable stored, so the webhook secret is derived from the token
// instead of being generated and saved.
export function webhookSecretOf(token: string) {
  return hmacHexOf(token, "chainos-github-webhook");
}

export async function signatureOf(secret: string, text: string) {
  return `${signaturePrefix}${await hmacHexOf(secret, text)}`;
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
  token: string,
) {
  const received = request.headers["x-hub-signature-256"];
  if (!received) return "The request has no GitHub signature.";
  const expected = await signatureOf(await webhookSecretOf(token), request.text);
  return isSame(received, expected)
    ? null
    : "The signature does not match the webhook this workflow set up.";
}

export function eventNamesOf(preset: EventPreset, custom: JsonValue) {
  if (preset === "all") return ["*"];
  if (preset !== "custom") return presetEvents[preset];
  const names = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) throw new Error("Enter at least one event.");
  const invalid = names.find((name) => !eventPattern.test(name));
  if (invalid) {
    throw new Error(
      `${invalid} is not an event. Use names such as push or pull_request, one per line.`,
    );
  }
  return [...new Set(names)];
}

export function actionNamesOf(value: JsonValue) {
  const names = textOf(value)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return names.length > 0 ? names : null;
}

export function isWanted(
  event: string | null,
  action: string | null,
  filter: { events: string[]; actions: string[] | null },
) {
  if (!event) return false;
  if (!filter.events.includes("*") && !filter.events.includes(event)) return false;
  return !filter.actions || (action !== null && filter.actions.includes(action));
}

export function actionOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.action) : null;
}

export function eventPayloadOf(body: JsonValue, headers: Record<string, string>): JsonValue {
  if (!isRecord(body)) throw new Error("The request is not a GitHub event.");
  const repository = isRecord(body.repository) ? stringOf(body.repository.full_name) : null;
  const sender = isRecord(body.sender) ? stringOf(body.sender.login) : null;
  return {
    event: headers["x-github-event"] ?? null,
    action: stringOf(body.action),
    id: headers["x-github-delivery"] ?? null,
    repository,
    sender,
    data: shapeOf(body),
    payload: body,
  };
}
