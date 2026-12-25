import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type AirtableCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  signal?: AbortSignal;
  deadline?: number;
};

export type AirtableRequest = PluginHttpRequest & {
  missing?: string;
  readOnly?: boolean;
};

export const apiBase = "https://api.airtable.com/v0";

export const pageSize = 100;

export const maxListResults = 10000;

// Airtable allows five requests a second per base, so requests made in a loop are spaced out.
export const paceMs = 210;

// After a 429 Airtable rejects requests for 30 seconds and may not send Retry-After.
const rateLimitWaitMs = 30_000;

const serverErrorWaitMs = 1000;

const maxAttempts = 3;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function listIn(value: JsonValue | undefined, key: string): JsonValue[] {
  const list = isRecord(value) ? value[key] : null;
  return Array.isArray(list) ? list : [];
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.token ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("The plugin has no personal access token.");
  return token;
}

function errorOf(body: JsonValue) {
  const error = isRecord(body) ? body.error : null;
  if (typeof error === "string") return { type: error, message: null };
  if (!isRecord(error)) return { type: null, message: null };
  return { type: stringOf(error.type), message: stringOf(error.message) };
}

function retryDelayOf(response: HttpResponseOutput, readOnly: boolean) {
  const header = response.headers["retry-after"];
  const seconds = header === undefined ? Number.NaN : Number(header);
  const asked = Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
  if (response.status === 429) return asked ?? rateLimitWaitMs;
  if (readOnly && [500, 502, 503, 504].includes(response.status)) return asked ?? serverErrorWaitMs;
  return null;
}

function failureOf(response: HttpResponseOutput, missing: string | undefined) {
  const { status, body } = response;
  const { type, message } = errorOf(body);
  const detail = message?.trim().replace(/\.+$/, "") || type;
  if (status === 401) {
    return "Airtable did not accept the personal access token. It may have been deleted or regenerated. Update the plugin with a current token.";
  }
  if (status === 429) return "Airtable is rate limiting these requests. Try again in a moment.";
  if (status === 403 || status === 404) {
    return `Airtable could not find ${missing ?? "that resource"}, or the token may not use it. Check the IDs or names, and that the token has the scopes this node needs and access to the base.`;
  }
  return detail
    ? `Airtable rejected the request: ${detail} (status ${status}).`
    : `Airtable rejected the request with status ${status}.`;
}

export async function callAirtable(
  call: AirtableCall,
  { missing, readOnly, ...request }: AirtableRequest,
): Promise<JsonValue> {
  const headers = { Authorization: `Bearer ${tokenOf(call.values)}` };
  const method = request.method ?? "GET";
  for (let attempt = 1; ; attempt++) {
    const response = await call.http.request({
      ...request,
      headers: { ...headers, ...request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    const delay = retryDelayOf(response, readOnly ?? method === "GET");
    const isTooLate = call.deadline !== undefined && Date.now() + (delay ?? 0) >= call.deadline;
    if (delay === null || delay > rateLimitWaitMs || isTooLate || attempt >= maxAttempts) {
      throw new Error(failureOf(response, missing));
    }
    await sleep(delay, call.signal);
  }
}

export async function listAll(
  call: AirtableCall,
  request: AirtableRequest,
  options: { key: string; max: number; keep?: (item: JsonValue) => boolean },
) {
  const items: JsonValue[] = [];
  let offset: string | null = null;
  for (;;) {
    const next: AirtableRequest = !offset
      ? request
      : request.method === "POST"
        ? { ...request, json: { ...(isRecord(request.json) ? request.json : {}), offset } }
        : { ...request, query: { ...request.query, offset } };
    const body = await callAirtable(call, next);
    const rows = listIn(body, options.key);
    items.push(...(options.keep ? rows.filter(options.keep) : rows));
    offset = isRecord(body) ? stringOf(body.offset) : null;
    if (items.length >= options.max) {
      return {
        items: items.slice(0, options.max),
        hasMore: offset !== null || items.length > options.max,
      };
    }
    if (!offset) return { items, hasMore: false };
    if (call.deadline !== undefined && Date.now() >= call.deadline && items.length > 0) {
      return { items, hasMore: true };
    }
    await sleep(paceMs, call.signal);
  }
}
