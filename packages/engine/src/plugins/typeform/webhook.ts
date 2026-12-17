import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import type { responseStatuses } from "./input.ts";
import { fieldsOf, responseOf, titlesOf } from "./shape.ts";

const signaturePrefix = "sha256=";

const partialEventType = "form_response_partial";

async function hmacOf(key: string, content: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, encoder.encode(content)));
}

// parse cannot read what enable stored, so the webhook secret is derived from the token
// instead of being generated and saved.
export async function webhookSecretOf(token: string) {
  const bytes = await hmacOf(token, "chainos-typeform-webhook");
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function signatureOf(secret: string, text: string) {
  const bytes = await hmacOf(secret, text);
  return `${signaturePrefix}${btoa(String.fromCharCode(...bytes))}`;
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
  const received = request.headers["typeform-signature"];
  if (!received) return "The request has no Typeform signature.";
  const expected = await signatureOf(await webhookSecretOf(token), request.text);
  return isSame(received, expected)
    ? null
    : "The signature does not match the webhook this workflow set up.";
}

export function webhookTagOf(webhookUrl: string) {
  const suffix = new URL(webhookUrl).pathname.split("/").pop()?.slice(0, 12) ?? "";
  return `chainos-${suffix.replace(/[^A-Za-z0-9_-]/g, "")}`;
}

export function eventTypesOf(status: (typeof responseStatuses)[number]) {
  return {
    form_response: status !== "partial",
    form_response_partial: status !== "completed",
  };
}

export function eventPayloadOf(body: JsonValue): JsonValue | null {
  const response = isRecord(body) && isRecord(body.form_response) ? body.form_response : null;
  if (!isRecord(body) || !response) return null;
  const definition = isRecord(response.definition) ? response.definition : null;
  const ending = isRecord(response.ending) ? response.ending : null;
  const eventType = stringOf(body.event_type);
  return {
    eventId: stringOf(body.event_id),
    eventType,
    isPartial: eventType === partialEventType,
    formId: stringOf(response.form_id),
    formTitle: stringOf(definition?.title),
    ...responseOf(response, titlesOf(fieldsOf(definition?.fields))),
    ending: ending ? { id: stringOf(ending.id), ref: stringOf(ending.ref) } : null,
    payload: body,
  };
}
