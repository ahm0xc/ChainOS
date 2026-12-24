import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export const agentBase = "https://agent.tinyfish.ai/v1";
export const searchBase = "https://api.search.tinyfish.ai";
export const fetchBase = "https://api.fetch.tinyfish.ai";

export const maxAgentSeconds = 1800;

const timeoutMarginMs = 30_000;
const maxRateLimitWaitMs = 5000;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function listOf(value: JsonValue | undefined) {
  return Array.isArray(value) ? value : [];
}

export function stringsOf(value: JsonValue | undefined) {
  return listOf(value).filter((item): item is string => typeof item === "string");
}

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function optionalTextOf(value: JsonValue | undefined) {
  const text = textOf(value ?? "").trim();
  return text || null;
}

export function requireText(value: JsonValue | undefined, message: string) {
  const text = optionalTextOf(value);
  if (!text) throw new Error(message);
  return text;
}

export function urlOf(value: JsonValue | undefined) {
  const url = requireText(value, "Enter a URL.");
  if (/\s/.test(url)) throw new Error(`${url} is not a valid URL.`);
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`;
}

export function listOptionOf(value: JsonValue | undefined) {
  const parts = Array.isArray(value)
    ? value.map((item) => textOf(item))
    : textOf(value ?? "").split(/[,\n]/);
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

export function urlListOf(value: JsonValue | undefined) {
  if (Array.isArray(value)) return listOptionOf(value);
  const text = textOf(value ?? "");
  const parts = text.includes("\n") ? text.split("\n") : text.split(/,\s+/);
  return parts.map((part) => part.trim()).filter((part) => part !== "");
}

export function integerOptionOf(
  value: JsonValue | undefined,
  rule: { label: string; min: number; max: number },
) {
  if (isBlank(value)) return null;
  const number = typeof value === "number" ? value : Number(textOf(value ?? "").trim());
  if (!Number.isInteger(number) || number < rule.min || number > rule.max) {
    throw new Error(`${rule.label} must be a whole number from ${rule.min} to ${rule.max}.`);
  }
  return number;
}

export function countryOf(value: JsonValue | undefined) {
  const country = optionalTextOf(value)?.toUpperCase() ?? null;
  if (country && !/^[A-Z]{2}$/.test(country)) {
    throw new Error(`${country} is not a country code. Use two letters such as US or DE.`);
  }
  return country;
}

export function schemaOf(value: JsonValue | undefined): JsonRecord | null {
  if (isBlank(value)) return null;
  let parsed = value ?? null;
  if (typeof parsed === "string") {
    try {
      parsed = JSON.parse(parsed) as JsonValue;
    } catch {
      throw new Error("The schema is not valid JSON. Check for a missing quote, comma or bracket.");
    }
  }
  if (!isRecord(parsed)) {
    throw new Error('The schema must be a JSON Schema object such as { "type": "object" }.');
  }
  return parsed;
}

export function headersOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim();
  if (!key) throw new Error("The plugin has no API key.");
  return { "X-API-Key": key };
}

export function httpTimeoutOf(seconds: number) {
  return seconds * 1000 + timeoutMarginMs;
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim() || null;
  if (!isRecord(body)) return null;
  const error = body.error;
  if (isRecord(error)) return stringOf(error.message) ?? stringOf(error.code);
  return stringOf(error) ?? stringOf(body.message);
}

export function failureOf(status: number, body: JsonValue) {
  const detail = detailOf(body);
  if (status === 401) {
    return "TinyFish did not accept the API key. Update the plugin with a current key.";
  }
  if (status === 402) {
    return "The TinyFish wallet balance is too low for this request. Add money at https://agent.tinyfish.ai/wallet, then try again.";
  }
  if (status === 403) {
    return detail ? `TinyFish refused the request: ${detail}` : "TinyFish refused the request.";
  }
  if (status === 429) {
    return "TinyFish is rate limiting these requests, or too many run at once. Try again in a moment.";
  }
  return detail
    ? `TinyFish rejected the request: ${detail} (status ${status}).`
    : `TinyFish rejected the request with status ${status}.`;
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

export async function callTinyfish(call: {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
  signal?: AbortSignal;
  acceptStatus?: (status: number, body: JsonValue) => boolean;
}): Promise<JsonRecord> {
  const headers = headersOf(call.values);
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    const body = isRecord(response.body) ? response.body : {};
    if (response.status < 400 || call.acceptStatus?.(response.status, response.body)) return body;
    const delay = retryDelayOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw new Error(failureOf(response.status, response.body));
    await sleep(delay, call.signal);
  }
}
