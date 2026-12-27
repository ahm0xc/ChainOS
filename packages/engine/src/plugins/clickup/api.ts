import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type ClickupCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  path: string;
  request?: Pick<PluginHttpRequest, "method" | "json">;
  missing?: string;
  allowMissing?: boolean;
  signal?: AbortSignal;
};

export const apiHost = "api.clickup.com";

export const apiBase = `https://${apiHost}/api/v2`;

export const taskPageSize = 100;

export const maxListResults = 1000;

const maxTaskPages = 50;

const personalTokenPrefix = "pk_";

const rateLimitWaitMs = 1000;
const maxRetryWaitMs = 5000;
const maxRetries = 2;

const tokenFailure =
  "ClickUp did not accept the API token. Copy it again from ClickUp under Settings, Apps, then update the plugin.";

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

// ClickUp sends IDs as text in some places and as numbers in others.
export function idTextOf(value: JsonValue | undefined) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value ? value : null;
}

export function listOf(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

export function tokenOf(values: InstallValues | null | undefined) {
  const token = (values?.token ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("The plugin has no API token.");
  return token;
}

// ClickUp takes a personal token bare and an OAuth access token as a bearer token.
export function authorizationOf(values: InstallValues | null | undefined) {
  const token = tokenOf(values);
  return { Authorization: token.startsWith(personalTokenPrefix) ? token : `Bearer ${token}` };
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim().slice(0, 300) || null;
  if (!isRecord(body)) return null;
  const message = (stringOf(body.err) ?? stringOf(body.error) ?? stringOf(body.message))
    ?.trim()
    .replace(/\.+$/, "");
  const code = stringOf(body.ECODE);
  if (!message) return code;
  return code ? `${message} (${code})` : message;
}

// X-RateLimit-Reset is the second at which the minute's allowance starts again.
function retryDelayOf(response: HttpResponseOutput, now: number) {
  const reset = Number(response.headers["x-ratelimit-reset"]);
  if (!Number.isFinite(reset) || reset <= 0) return rateLimitWaitMs;
  return Math.max(0, Math.ceil(reset * 1000 - now));
}

function isRetryable(response: HttpResponseOutput, method: string) {
  if (response.status === 429) return true;
  return method === "GET" && [502, 503, 504].includes(response.status);
}

function failureOf(response: HttpResponseOutput, call: ClickupCall) {
  const { status } = response;
  const detail = detailOf(response.body);
  if (status === 401) {
    return detail && /team/i.test(detail)
      ? `ClickUp refused the request: ${detail}. The token has no access to that Workspace, or the ID belongs to something else.`
      : tokenFailure;
  }
  if (status === 403) {
    return `ClickUp refused the request${detail ? `: ${detail}` : ""}. The person the token belongs to may not have access to this, or the plan may not include it.`;
  }
  if (status === 404) {
    return `ClickUp could not find ${call.missing ?? "that item"}. Check the ID, and that the person the token belongs to can see it.`;
  }
  if (status === 429) {
    return "ClickUp is rate limiting these requests. Try again in a minute.";
  }
  return detail
    ? `ClickUp rejected the request: ${detail} (status ${status}).`
    : `ClickUp rejected the request with status ${status}.`;
}

export async function callClickup(call: ClickupCall): Promise<JsonValue> {
  const headers = authorizationOf(call.values);
  const method = call.request?.method ?? "GET";
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      url: `${apiBase}${call.path}`,
      headers,
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (response.status === 404 && call.allowMissing) return null;
    const delay = retryDelayOf(response, Date.now());
    const canRetry =
      attempt < maxRetries && isRetryable(response, method) && delay <= maxRetryWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

export function pathOf(path: string, query: [string, string | null][] = []) {
  const params = new URLSearchParams();
  for (const [key, value] of query) {
    if (value !== null && value !== "") params.append(key, value);
  }
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

// Task lists come in numbered pages of a hundred. last_page is missing from the Workspace-wide
// list, where a page that is not full is the last one.
export async function listTasks(
  call: ClickupCall & {
    query: [string, string | null][];
    max: number;
    keep?: (task: JsonValue) => boolean;
  },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  for (let page = 0; ; page++) {
    const body = await callClickup({
      ...call,
      path: pathOf(call.path, [...call.query, ["page", String(page)]]),
    });
    const rows = isRecord(body) ? listOf(body.tasks) : [];
    const kept = call.keep ? rows.filter(call.keep) : rows;
    items.push(...kept);
    const isLast =
      isRecord(body) && typeof body.last_page === "boolean"
        ? body.last_page
        : rows.length < taskPageSize;
    if (items.length >= call.max) {
      return { items: items.slice(0, call.max), hasMore: !isLast || items.length > call.max };
    }
    if (isLast || rows.length === 0) return { items, hasMore: false };
    if (page + 1 >= maxTaskPages) return { items, hasMore: true };
  }
}
