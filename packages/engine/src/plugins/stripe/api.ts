import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { HttpMethod, InstallValues, PluginHttp } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type StripeCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  path: string;
  method?: HttpMethod;
  query?: JsonRecord;
  form?: JsonRecord;
  missing?: string;
  allowMissing?: boolean;
  signal?: AbortSignal;
};

export const apiHost = "api.stripe.com";

export const apiBase = `https://${apiHost}`;

export const pageSize = 100;

export const maxListResults = 1000;

const rateLimitWaitMs = 1000;
const maxRetryWaitMs = 5000;
const maxRetries = 2;

const keyFailure =
  "Stripe did not accept the API key. Copy a secret or restricted key again from the Stripe Dashboard under Developers, API keys, then update the plugin.";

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

export function listOf(value: JsonValue | undefined): JsonValue[] {
  return Array.isArray(value) ? value : [];
}

export function keyOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("The plugin has no API key.");
  return key;
}

export function modeOf(key: string) {
  return /^(sk|rk)_test_/.test(key) ? "test" : "live";
}

// Stripe reads nested values from bracketed names, as in items[0][price]=price_1. An empty
// string clears a field, which is how null is sent.
export function formPairsOf(value: JsonValue, prefix = ""): [string, string][] {
  if (value === null) return prefix ? [[prefix, ""]] : [];
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => formPairsOf(item, `${prefix}[${index}]`));
  }
  if (typeof value === "object") {
    return Object.entries(value).flatMap(([key, inner]) =>
      formPairsOf(inner, prefix ? `${prefix}[${key}]` : key),
    );
  }
  return prefix ? [[prefix, String(value)]] : [];
}

export function formOf(value: JsonRecord) {
  return formPairsOf(value)
    .map(([key, text]) => `${encodeURIComponent(key)}=${encodeURIComponent(text)}`)
    .join("&");
}

function detailOf(body: JsonValue) {
  const error = isRecord(body) ? body.error : null;
  if (typeof error === "string") return error.trim() || null;
  if (!isRecord(error)) return null;
  const message = stringOf(error.message)?.trim().replace(/\.+$/, "") ?? null;
  const param = stringOf(error.param);
  if (!message) return stringOf(error.code) ?? stringOf(error.type);
  return param && !message.includes(param) ? `${message} (${param})` : message;
}

function isDeclined(body: JsonValue) {
  return isRecord(body) && isRecord(body.error) && body.error.type === "card_error";
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : rateLimitWaitMs;
}

function isRetryable(response: HttpResponseOutput) {
  return [429, 500, 502, 503, 504].includes(response.status);
}

function failureOf(response: HttpResponseOutput, call: StripeCall) {
  const { status } = response;
  const detail = detailOf(response.body);
  if (status === 401) return keyFailure;
  if (status === 403) {
    return `Stripe refused the request${detail ? `: ${detail}` : ""}. A restricted key needs permission for this, so check its permissions in the Stripe Dashboard.`;
  }
  if (status === 404) {
    return `Stripe could not find ${call.missing ?? "that item"}. Check the ID, and that the key is for the same mode, test or live, as the item.`;
  }
  if (status === 429) return "Stripe is rate limiting these requests. Try again in a moment.";
  if (isDeclined(response.body)) {
    return `Stripe declined the payment${detail ? `: ${detail}` : ""}.`;
  }
  return detail
    ? `Stripe rejected the request: ${detail} (status ${status}).`
    : `Stripe rejected the request with status ${status}.`;
}

// A POST carries an idempotency key, so sending it again after a failure cannot charge twice.
export async function callStripe(call: StripeCall): Promise<JsonRecord> {
  const method = call.method ?? "GET";
  const query = Object.fromEntries(formPairsOf(call.query ?? {}));
  const headers: Record<string, string> = { Authorization: `Bearer ${keyOf(call.values)}` };
  if (method === "POST") {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    headers["Idempotency-Key"] = crypto.randomUUID();
  }
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      method,
      url: `${apiBase}${call.path}`,
      headers,
      ...(Object.keys(query).length > 0 ? { query } : {}),
      ...(method === "POST" ? { body: formOf(call.form ?? {}) } : {}),
      failOnErrorStatus: false,
    });
    if (response.status < 400) return recordOf(response.body);
    if (response.status === 404 && call.allowMissing) return {};
    const delay = retryDelayOf(response);
    const canRetry = attempt < maxRetries && isRetryable(response) && delay <= maxRetryWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}

// Lists page from the ID of the last row, and searches from the next_page token.
export async function listAll(
  call: StripeCall & { max: number },
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  let cursor: JsonRecord = {};
  for (;;) {
    const limit = Math.min(pageSize, Math.max(1, call.max - items.length));
    const body = await callStripe({ ...call, query: { ...call.query, limit, ...cursor } });
    const rows = listOf(body.data);
    items.push(...rows);
    const hasMore = body.has_more === true;
    if (items.length >= call.max || !hasMore || rows.length === 0) {
      return { items: items.slice(0, call.max), hasMore };
    }
    const nextPage = stringOf(body.next_page);
    const lastId = stringOf(recordOf(rows.at(-1)).id);
    if (nextPage) cursor = { page: nextPage };
    else if (lastId) cursor = { starting_after: lastId };
    else return { items, hasMore };
  }
}

export async function accountOf(call: Pick<StripeCall, "http" | "values">) {
  const key = keyOf(call.values);
  const response = await call.http.request({
    url: `${apiBase}/v1/account`,
    headers: { Authorization: `Bearer ${key}` },
    failOnErrorStatus: false,
  });
  if (response.status === 401) throw new Error(keyFailure);
  if (response.status >= 400 && response.status !== 403) {
    throw new Error(failureOf(response, { ...call, path: "/v1/account" }));
  }
  const account = response.status === 403 ? {} : recordOf(response.body);
  const name =
    stringOf(recordOf(recordOf(account.settings).dashboard).display_name) ??
    stringOf(recordOf(account.business_profile).name) ??
    stringOf(account.email);
  return { name: name?.trim() || null, mode: modeOf(key) };
}
