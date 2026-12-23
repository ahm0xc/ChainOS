import type { JsonValue } from "../../graph.ts";
import type { WebhookParseResult } from "../contract.ts";
import { isRecord, numberOf, stringOf } from "./api.ts";
import { groundingOf, rows, searchResultOf } from "./shape.ts";
import { websetItemOf, websetOf, websetSearchOf } from "./websets.ts";

export const monitorFormat = "monitor-event.v1";

export const websetsFormat = "websets-event.v1";

export const runCompleted = "monitor.run.completed";

const toleranceSeconds = 5 * 60;

const notActivated =
  "This trigger is not set up in Exa yet. Publish the workflow and turn it on, so ChainOS can register it with Exa.";

export function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

export const skipped = () => answerOf(200, { skipped: true });

export async function signatureOf(secret: string, timestamp: string, text: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    imported,
    encoder.encode(`${timestamp}.${text}`),
  );
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

function signatureParts(header: string) {
  const pairs = header.split(",").map((part) => {
    const index = part.indexOf("=");
    return index < 0 ? ["", ""] : [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  });
  return {
    timestamp: pairs.find(([key]) => key === "t")?.[1] ?? null,
    signatures: pairs.filter(([key]) => key === "v1").map(([, value]) => value!.toLowerCase()),
  };
}

export function stateOf(state: JsonValue | undefined, idKey: string) {
  const record = isRecord(state) ? state : {};
  return { id: stringOf(record[idKey]), secret: stringOf(record.secret) };
}

export async function rejectionOf(
  request: { headers: Record<string, string>; text: string },
  secret: string | null,
  format: string,
  now = Date.now(),
): Promise<WebhookParseResult | null> {
  if (!secret) return answerOf(401, { error: notActivated });
  const header = request.headers["exa-signature"];
  if (!header) return answerOf(401, { error: "The request has no Exa signature." });
  const { timestamp, signatures } = signatureParts(header);
  const seconds = Number(timestamp);
  if (
    !timestamp ||
    !Number.isFinite(seconds) ||
    Math.abs(now / 1000 - seconds) > toleranceSeconds
  ) {
    return answerOf(401, { error: "The request timestamp is too far from the current time." });
  }
  const expected = await signatureOf(secret, timestamp, request.text);
  if (!signatures.some((signature) => isSame(signature, expected))) {
    return answerOf(401, {
      error: "The signature does not match the webhook this workflow set up in Exa.",
    });
  }
  const received = request.headers["exa-webhook-format"];
  return received && received !== format ? skipped() : null;
}

export function eventOf(body: JsonValue) {
  const event = isRecord(body) ? body : {};
  return {
    id: stringOf(event.id),
    type: stringOf(event.type),
    data: isRecord(event.data) ? event.data : {},
    createdAt: stringOf(event.createdAt),
  };
}

function runOf(event: ReturnType<typeof eventOf>) {
  return {
    eventId: event.id,
    eventType: event.type,
    monitorId: stringOf(event.data.monitorId),
    runId: stringOf(event.data.id),
    status: stringOf(event.data.status),
    failReason: isFailedRun(event) ? stringOf(event.data.failReason) : null,
  };
}

export function isFailedRun(event: ReturnType<typeof eventOf>) {
  const status = stringOf(event.data.status);
  return status !== null && status !== "completed";
}

export function monitorRunOf(
  body: JsonValue,
  monitorId: string | null,
  monitorType: "search" | "url",
) {
  const event = eventOf(body);
  if (event.type !== runCompleted || !monitorId) return null;
  if (stringOf(event.data.monitorId) !== monitorId) return null;
  const type = stringOf(event.data.type) ?? "search";
  if (type !== monitorType) return null;
  return event;
}

export function searchRunPayloadOf(event: ReturnType<typeof eventOf>) {
  const output = isRecord(event.data.output) ? event.data.output : {};
  const results = rows(output.results).map((item) => searchResultOf(item));
  return {
    ...runOf(event),
    count: results.length,
    results,
    output: output.content ?? null,
    grounding: groundingOf(output.grounding),
    startedAt: stringOf(event.data.startedAt),
    completedAt: stringOf(event.data.completedAt),
    createdAt: event.createdAt,
  };
}

export function urlRunPayloadOf(event: ReturnType<typeof eventOf>) {
  const output = isRecord(event.data.output) ? event.data.output : {};
  const results = rows(output.results);
  const changes = results
    .filter((item) => item.hasChange === true)
    .map((item) => ({
      url: stringOf(item.url) ?? "",
      content: item.content ?? null,
      diff: stringOf(item.diff),
      fetchedAt: stringOf(item.fetchedAt),
      previousFetchedAt: stringOf(item.previousFetchedAt),
    }));
  const pages = results.map((item) => ({
    url: stringOf(item.url) ?? "",
    hasChange: item.hasChange === true,
    statusCode: numberOf(item.statusCode),
    fetchedAt: stringOf(item.fetchedAt),
    previousFetchedAt: stringOf(item.previousFetchedAt),
    error: isRecord(item.error) ? stringOf(item.error.tag) : stringOf(item.error),
  }));
  return {
    ...runOf(event),
    changed: changes.length > 0,
    changedCount: changes.length,
    changes,
    pages,
    hasMore: output.hasMore === true,
    completedAt: stringOf(event.data.completedAt),
    createdAt: event.createdAt,
  };
}

export function isWebsetEvent(type: string | null) {
  return type !== null && !type.startsWith("webset.item.") && !type.startsWith("webset.search.");
}

export function websetIdOf(event: ReturnType<typeof eventOf>) {
  return stringOf(isWebsetEvent(event.type) ? event.data.id : event.data.websetId);
}

export function matchesWebset(event: ReturnType<typeof eventOf>, filter: string | null) {
  if (!filter) return true;
  if (websetIdOf(event) === filter) return true;
  return isWebsetEvent(event.type) && stringOf(event.data.externalId) === filter;
}

export function websetPayloadOf(event: ReturnType<typeof eventOf>) {
  const type = event.type ?? "";
  return {
    eventId: event.id,
    eventType: event.type,
    websetId: websetIdOf(event),
    createdAt: event.createdAt,
    item: type.startsWith("webset.item.") ? websetItemOf(event.data) : null,
    webset: isWebsetEvent(event.type) ? websetOf(event.data) : null,
    search: type.startsWith("webset.search.") ? websetSearchOf(event.data) : null,
  };
}
