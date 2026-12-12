import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type ClerkCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
  missing?: string;
  signal?: AbortSignal;
};

export const apiBase = "https://api.clerk.com/v1";

export const pageSize = 500;

export const maxListResults = 1000;

const maxRateLimitWaitMs = 5000;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function secretKeyOf(values: InstallValues | null | undefined) {
  const key = (values?.secretKey ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("The plugin has no secret key.");
  return key;
}

export function isLiveKey(values: InstallValues | null | undefined) {
  return secretKeyOf(values).startsWith("sk_live_");
}

function detailOf(body: JsonValue) {
  const first = isRecord(body) && Array.isArray(body.errors) ? body.errors[0] : null;
  if (!isRecord(first)) return null;
  return stringOf(first.long_message) ?? stringOf(first.message);
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

function failureOf(response: HttpResponseOutput, call: ClerkCall) {
  const detail = detailOf(response.body);
  const { status } = response;
  if (status === 401) {
    return "Clerk did not accept the secret key. Update the plugin with a current key from the API keys page of the Clerk dashboard.";
  }
  if (status === 403) {
    return `Clerk refused the request${detail ? `: ${detail}` : ""}. Check that the feature is turned on for this Clerk instance.`;
  }
  if (status === 404) {
    return `Clerk could not find ${call.missing ?? "that resource"}. Check the ID and that the plugin uses the key of the right instance.`;
  }
  if (status === 429) {
    return "Clerk is rate limiting these requests. Try again in a moment.";
  }
  return detail
    ? `Clerk rejected the request: ${detail} (status ${status}).`
    : `Clerk rejected the request with status ${status}.`;
}

export async function callClerk(call: ClerkCall): Promise<JsonValue> {
  const headers = { Authorization: `Bearer ${secretKeyOf(call.values)}` };
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    const delay = retryDelayOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

function pageOf(body: JsonValue) {
  if (Array.isArray(body)) return body;
  return isRecord(body) && Array.isArray(body.data) ? body.data : [];
}

// Clerk lists come back either as a bare array or as { data, total_count }, so one row past
// the limit is asked for and the answer to "is there more" never depends on a total.
export async function listItems(
  call: ClerkCall & { max: number },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  const target = call.max + 1;
  for (;;) {
    const limit = Math.min(pageSize, target - items.length);
    const body = await callClerk({
      ...call,
      request: {
        ...call.request,
        query: { ...call.request.query, limit: String(limit), offset: String(items.length) },
      },
    });
    const page = pageOf(body);
    items.push(...page);
    if (page.length < limit || items.length >= target) {
      return { items: items.slice(0, call.max), hasMore: items.length > call.max };
    }
  }
}
