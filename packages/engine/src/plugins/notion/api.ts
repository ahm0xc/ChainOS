import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type NotionCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
  missing?: string;
  missingStatuses?: number[];
  signal?: AbortSignal;
};

export const apiBase = "https://api.notion.com/v1";

export const apiVersion = "2026-03-11";

export const pageSize = 100;

export const maxListResults = 10000;

const maxRetryWaitMs = 5000;

const maxAttempts = 3;

const shareHint =
  "Check that the page or database is shared with the integration: open it in Notion, choose ••• then Connections, and add the integration.";

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.token ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("The plugin has no integration secret.");
  return token;
}

function codeOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.code) : null;
}

function messageOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.message) : null;
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  return response.status === 429 ? 1000 : null;
}

function isRetryable(response: HttpResponseOutput, method: string) {
  if (response.status === 429 || response.status === 529) {
    return codeOf(response.body) !== "public_api_request_blocked";
  }
  const safe = method === "GET" || method === "DELETE";
  return safe && [500, 502, 503, 504].includes(response.status);
}

function failureOf(response: HttpResponseOutput, call: NotionCall) {
  const { status, body } = response;
  const code = codeOf(body);
  const detail = messageOf(body)?.trim().replace(/\.+$/, "") ?? null;
  if (status === 401 || code === "unauthorized") {
    return "Notion did not accept the integration secret. It may have been revoked or regenerated. Update the plugin with the current secret.";
  }
  if (status === 429 || code === "rate_limited") {
    return "Notion is rate limiting these requests. Try again in a moment.";
  }
  if (code === "restricted_resource" || status === 403) {
    if (detail && /personal access token/i.test(detail)) {
      return `Notion refused the request: ${detail}. Use an internal integration secret for this node.`;
    }
    return `Notion refused the request${detail ? `: ${detail}` : ""}. Check that the integration has the capabilities this node needs, such as Read content, Update content, Insert content or Read user information.`;
  }
  if (status === 404 || code === "object_not_found") {
    return `Notion could not find ${call.missing ?? "that object"}. ${shareHint}`;
  }
  if (status === 529 || code === "service_overload") {
    return "Notion is overloaded right now. Try again in a moment.";
  }
  return detail
    ? `Notion rejected the request: ${detail} (status ${status}).`
    : `Notion rejected the request with status ${status}.`;
}

export async function callNotion(call: NotionCall): Promise<JsonValue> {
  const headers = {
    Authorization: `Bearer ${tokenOf(call.values)}`,
    "Notion-Version": apiVersion,
  };
  const method = call.request.method ?? "GET";
  for (let attempt = 1; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (call.missingStatuses?.includes(response.status)) return null;
    const delay = retryDelayOf(response) ?? 1000;
    const canRetry =
      attempt < maxAttempts && isRetryable(response, method) && delay <= maxRetryWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

// Notion pages with an opaque cursor, which goes in the query string for GET and in the body
// for POST. A page can hold fewer rows than asked while more remain, so has_more decides.
export async function listAll(
  call: NotionCall & { max: number; itemsKey?: string },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  const isPost = call.request.method === "POST" || call.request.method === "PATCH";
  let cursor: string | null = null;
  for (;;) {
    const size = String(Math.min(pageSize, Math.max(1, call.max - items.length)));
    const request: PluginHttpRequest = isPost
      ? {
          ...call.request,
          json: {
            ...(isRecord(call.request.json) ? call.request.json : {}),
            page_size: Number(size),
            ...(cursor ? { start_cursor: cursor } : {}),
          },
        }
      : {
          ...call.request,
          query: {
            ...call.request.query,
            page_size: size,
            ...(cursor ? { start_cursor: cursor } : {}),
          },
        };
    const body = await callNotion({ ...call, request });
    const rows = isRecord(body) ? body[call.itemsKey ?? "results"] : null;
    if (Array.isArray(rows)) items.push(...rows);
    const more = isRecord(body) && body.has_more === true;
    cursor = isRecord(body) ? stringOf(body.next_cursor) : null;
    if (items.length >= call.max) {
      return { items: items.slice(0, call.max), hasMore: more || items.length > call.max };
    }
    if (!more || !cursor) return { items, hasMore: false };
  }
}
