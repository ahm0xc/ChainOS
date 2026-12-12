import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type Permission =
  | "customer_information:customers:read"
  | "customer_information:customers:read_write"
  | "customer_information:subscriptions:read"
  | "customer_information:purchases:read"
  | "project_configuration:entitlements:read"
  | "project_configuration:offerings:read"
  | "project_configuration:products:read"
  | "project_configuration:integrations:read_write"
  | "charts_metrics:overview:read";

export type RevenueCatCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
  permission?: Permission;
  missing?: string;
  allowMissing?: boolean;
  signal?: AbortSignal;
};

export const apiBase = "https://api.revenuecat.com/v2";

export const pageSize = 100;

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
  if (!key) throw new Error("The plugin has no secret API key.");
  return key;
}

export function projectIdOf(values: InstallValues | null | undefined) {
  const id = (values?.projectId ?? "").trim();
  if (!id) throw new Error("The plugin has no project ID.");
  return id;
}

export function projectUrl(values: InstallValues | null | undefined, path: string) {
  return `${apiBase}/projects/${encodeURIComponent(projectIdOf(values))}${path}`;
}

function detailOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.message) : null;
}

function retryDelayOf(response: HttpResponseOutput) {
  const backoff = isRecord(response.body) ? response.body.backoff_ms : null;
  if (typeof backoff === "number" && backoff >= 0) return Math.ceil(backoff);
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

function failureOf(response: HttpResponseOutput, call: RevenueCatCall) {
  const detail = detailOf(response.body);
  const { status } = response;
  if (status === 401) {
    return "RevenueCat did not accept the secret API key. Update the plugin with a current V2 secret key, since V1 keys do not work.";
  }
  if (status === 403) {
    return call.permission
      ? `The API key is not allowed to do this. In RevenueCat, open the project settings, then API keys, and give the key the ${call.permission} permission.`
      : `RevenueCat refused the request${detail ? `: ${detail}` : ""}. Check the permissions of the API key.`;
  }
  if (status === 404) {
    return `RevenueCat could not find ${call.missing ?? "that resource"}. Check the ID and that the project ID in the plugin is right.`;
  }
  if (status === 429) {
    return "RevenueCat is rate limiting these requests. Try again in a moment.";
  }
  return detail
    ? `RevenueCat rejected the request: ${detail} (status ${status}).`
    : `RevenueCat rejected the request with status ${status}.`;
}

export async function callRevenueCat(call: RevenueCatCall): Promise<JsonValue> {
  const headers = { Authorization: `Bearer ${secretKeyOf(call.values)}` };
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (response.status === 404 && call.allowMissing) return null;
    const delay = retryDelayOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

function cursorOf(body: JsonValue) {
  const next = isRecord(body) ? stringOf(body.next_page) : null;
  if (!next) return null;
  return new URL(next, apiBase).searchParams.get("starting_after");
}

export async function listItems(
  call: RevenueCatCall & { max: number },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  let cursor: string | null = null;
  for (;;) {
    const body = await callRevenueCat({
      ...call,
      request: {
        ...call.request,
        query: {
          ...call.request.query,
          limit: String(Math.min(pageSize, call.max - items.length)),
          ...(cursor ? { starting_after: cursor } : {}),
        },
      },
    });
    const page = isRecord(body) && Array.isArray(body.items) ? body.items : [];
    items.push(...page);
    cursor = cursorOf(body);
    if (!cursor || page.length === 0) return { items, hasMore: false };
    if (items.length >= call.max) return { items, hasMore: true };
  }
}
