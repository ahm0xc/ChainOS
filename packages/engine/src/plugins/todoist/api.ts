import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type TodoistCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  path: string;
  request?: Omit<PluginHttpRequest, "url">;
  missing?: string;
  signal?: AbortSignal;
};

export const apiHost = "api.todoist.com";

export const apiBase = `https://${apiHost}/api/v1`;

export const authorizeUrl = "https://app.todoist.com/oauth/authorize";

export const tokenUrl = `https://${apiHost}/oauth/access_token`;

export const pageSize = 200;

export const maxListResults = 1000;

const rateLimitWaitMs = 1000;
const maxRetryWaitMs = 5000;
const maxRetries = 2;

const tokenFailure =
  "Todoist did not accept the API token. Copy it again from Todoist under Settings, Integrations, Developer, then update the plugin.";

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function listOf(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.token ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("The plugin has no API token.");
  return token;
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim().slice(0, 300) || null;
  if (!isRecord(body)) return null;
  const message = stringOf(body.error)?.trim().replace(/\.+$/, "") ?? null;
  const extra = isRecord(body.error_extra) ? body.error_extra : null;
  const argument = extra ? stringOf(extra.argument) : null;
  return message && argument ? `${message} (${argument})` : message;
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : rateLimitWaitMs;
}

function isRetryable(response: HttpResponseOutput, method: string) {
  if (response.status === 429) return true;
  return method === "GET" && [502, 503, 504].includes(response.status);
}

function failureOf(response: HttpResponseOutput, call: TodoistCall) {
  const { status } = response;
  const detail = detailOf(response.body);
  if (status === 401) return tokenFailure;
  if (status === 403) {
    return `Todoist refused the request${detail ? `: ${detail}` : ""}. The account may not have access to this, or its plan may not include it.`;
  }
  if (status === 404) {
    return `Todoist could not find ${call.missing ?? "that item"}. Check the ID, and that the account of the token can see it.`;
  }
  if (status === 429) {
    return "Todoist is rate limiting these requests. Try again in a moment.";
  }
  return detail
    ? `Todoist rejected the request: ${detail} (status ${status}).`
    : `Todoist rejected the request with status ${status}.`;
}

export async function callTodoist(call: TodoistCall): Promise<JsonValue> {
  const headers = { Authorization: `Bearer ${tokenOf(call.values)}` };
  const method = call.request?.method ?? "GET";
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      url: `${apiBase}${call.path}`,
      headers: { ...headers, ...call.request?.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    const delay = retryDelayOf(response);
    const canRetry =
      attempt < maxRetries && isRetryable(response, method) && delay <= maxRetryWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

// Todoist pages with an opaque cursor. Active lists return their rows under results and the
// completed-task lists under items; next_cursor is null or missing on the last page.
export async function listAll(
  call: TodoistCall & { max: number; itemsKey?: string },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  let cursor: string | null = null;
  for (;;) {
    const limit = String(Math.min(pageSize, Math.max(1, call.max - items.length)));
    const body = await callTodoist({
      ...call,
      request: {
        ...call.request,
        query: { ...call.request?.query, limit, ...(cursor ? { cursor } : {}) },
      },
    });
    const rows = isRecord(body) ? listOf(body[call.itemsKey ?? "results"]) : listOf(body);
    items.push(...rows);
    cursor = isRecord(body) ? stringOf(body.next_cursor) : null;
    if (items.length >= call.max) {
      return {
        items: items.slice(0, call.max),
        hasMore: Boolean(cursor) || items.length > call.max,
      };
    }
    if (!cursor || rows.length === 0) return { items, hasMore: false };
  }
}
