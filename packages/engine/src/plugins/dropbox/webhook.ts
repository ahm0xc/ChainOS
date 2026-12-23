import type { JsonValue } from "../../graph.ts";
import type { InstallValues, WebhookParseResult, WebhookRequest } from "../contract.ts";
import { isRecord } from "../google/api.ts";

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

export function signatureOf(appSecret: string, text: string) {
  return hmacHexOf(appSecret, text);
}

function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function stringsOf(value: JsonValue | undefined) {
  return Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
}

export function changePayloadOf(body: JsonValue): JsonValue {
  const record = isRecord(body) ? body : {};
  const accounts = isRecord(record.list_folder) ? stringsOf(record.list_folder.accounts) : [];
  return { accounts, count: accounts.length, payload: record };
}

export async function parseChange(
  request: WebhookRequest,
  installed: InstallValues | null,
): Promise<WebhookParseResult> {
  if (request.method === "GET") {
    const challenge = request.query.challenge;
    if (!challenge) return answerOf(400, { error: "The request has no Dropbox challenge." });
    // Dropbox checks a new webhook address by asking it to send this value back as plain text.
    return {
      response: {
        status: 200,
        headers: { "Content-Type": "text/plain", "X-Content-Type-Options": "nosniff" },
        body: challenge,
      },
    };
  }
  const appSecret = installed?.clientSecret?.trim() ?? "";
  const received = request.headers["x-dropbox-signature"];
  if (!appSecret || !received) {
    return answerOf(401, { error: "The request has no Dropbox signature." });
  }
  if (!isSame(received, await signatureOf(appSecret, request.text))) {
    return answerOf(401, {
      error: "The signature does not match the app secret of the Dropbox plugin.",
    });
  }
  return { payload: changePayloadOf(request.body) };
}
