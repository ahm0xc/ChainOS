import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type ResendCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  path: string;
  request?: Omit<PluginHttpRequest, "url">;
  missing?: string;
  signal?: AbortSignal;
};

export const apiHost = "api.resend.com";

export const apiBase = `https://${apiHost}`;

export const pageSize = 100;

export const maxListResults = 1000;

const rateLimitWaitMs = 1000;
const maxRetryWaitMs = 5000;
const maxRetries = 2;

const quotaErrors = ["daily_quota_exceeded", "monthly_quota_exceeded"];

const keyFailure =
  "Resend did not accept the API key. Create a new one on the API Keys page of the Resend dashboard, then update the plugin.";

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function listOf(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

export function apiKeyOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("The plugin has no API key.");
  return key;
}

function errorNameOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.name) : null;
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim().slice(0, 300) || null;
  if (!isRecord(body)) return null;
  return stringOf(body.message)?.trim().replace(/\.+$/, "") || null;
}

export function isRestrictedKey(response: HttpResponseOutput) {
  return (
    response.status === 401 &&
    errorNameOf(response.body) === "restricted_api_key" &&
    /only send/i.test(detailOf(response.body) ?? "")
  );
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : rateLimitWaitMs;
}

function isRetryable(response: HttpResponseOutput, method: string) {
  if (response.status === 429) return !quotaErrors.includes(errorNameOf(response.body) ?? "");
  return method === "GET" && [502, 503, 504].includes(response.status);
}

export function failureOf(response: HttpResponseOutput, call: { missing?: string }) {
  const { status } = response;
  const name = errorNameOf(response.body);
  const detail = detailOf(response.body);
  if (isRestrictedKey(response)) {
    return "This API key can only send emails. Create a key with Full access on the API Keys page of the Resend dashboard to use this node.";
  }
  if (name === "missing_api_key" || /api key is invalid/i.test(detail ?? "")) return keyFailure;
  if (status === 401) return keyFailure;
  if (status === 403) {
    return `Resend refused the request${detail ? `: ${detail}` : ""}. Check that the sending domain is verified and that the plan includes this.`;
  }
  if (status === 404) {
    return `Resend could not find ${call.missing ?? "that item"}. Check the ID, and that the API key belongs to the right team.`;
  }
  if (name === "daily_quota_exceeded") {
    return "The Resend team has reached its daily email quota. It resets at midnight UTC, or upgrade the plan to remove it.";
  }
  if (name === "monthly_quota_exceeded") {
    return "The Resend team has reached its monthly email quota. Upgrade the plan to send more.";
  }
  if (status === 429) return "Resend is rate limiting these requests. Try again in a moment.";
  return detail
    ? `Resend rejected the request: ${detail} (status ${status}).`
    : `Resend rejected the request with status ${status}.`;
}

export async function requestResend(call: ResendCall): Promise<HttpResponseOutput> {
  const headers = { Authorization: `Bearer ${apiKeyOf(call.values)}` };
  const method = call.request?.method ?? "GET";
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      url: `${apiBase}${call.path}`,
      headers: { ...headers, ...call.request?.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response;
    const delay = retryDelayOf(response);
    const canRetry =
      attempt < maxRetries && isRetryable(response, method) && delay <= maxRetryWaitMs;
    if (!canRetry) return response;
    await sleep(delay, call.signal);
  }
}

export async function callResend(call: ResendCall): Promise<JsonValue> {
  const response = await requestResend(call);
  if (response.status >= 400) throw new Error(failureOf(response, call));
  return response.body;
}

// Resend pages with the ID of the last row as the cursor, and says in has_more whether another
// page follows.
export async function listAll(
  call: ResendCall & { max: number },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  let after: string | null = null;
  for (;;) {
    const limit = String(Math.min(pageSize, Math.max(1, call.max - items.length)));
    const body = await callResend({
      ...call,
      request: {
        ...call.request,
        query: { ...call.request?.query, limit, ...(after ? { after } : {}) },
      },
    });
    const rows = isRecord(body) ? listOf(body.data) : [];
    items.push(...rows);
    const last = rows[rows.length - 1];
    after = isRecord(last) ? stringOf(last.id) : null;
    const hasMore = isRecord(body) && body.has_more === true;
    if (items.length >= call.max) {
      return { items: items.slice(0, call.max), hasMore: hasMore || items.length > call.max };
    }
    if (!hasMore || !after || rows.length === 0) return { items, hasMore: false };
  }
}
