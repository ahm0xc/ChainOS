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
// Kept under the run timeout, 15 minutes by default, so the node can still report the run ID.
export const maxRunWaitMs = 13 * 60_000;

const timeoutMarginMs = 30_000;
const maxRateLimitWaitMs = 5000;
const statusTimeoutMs = 30_000;
const pollSteps = [2000, 2000, 3000, 5000];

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

// A comma can be part of a path or query, but never of a host name.
function urlsInLine(line: string) {
  return line.split(/,(?=\s|https?:\/\/|$)/i).flatMap((part) => {
    const urls: string[] = [];
    let rest = part.trim();
    let match: RegExpExecArray | null;
    while ((match = /^((?:https?:\/\/)?[^/?#,]+),(.*)$/i.exec(rest))) {
      urls.push(match[1]!);
      rest = match[2]!.trim();
    }
    return [...urls, rest];
  });
}

export function urlListOf(value: JsonValue | undefined) {
  if (Array.isArray(value)) return listOptionOf(value);
  const parts = textOf(value ?? "")
    .split("\n")
    .flatMap(urlsInLine);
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
}): Promise<JsonRecord> {
  const headers = headersOf(call.values);
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) {
      if (isRecord(response.body)) return response.body;
      throw new Error("TinyFish sent a reply that could not be read, because it is not JSON.");
    }
    const delay = retryDelayOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) {
      throw Object.assign(new Error(failureOf(response.status, response.body)), {
        status: response.status,
      });
    }
    await sleep(delay, call.signal);
  }
}

function isTransient(error: unknown) {
  const status = error instanceof Error && "status" in error ? error.status : null;
  if (typeof status !== "number") return true;
  return status === 408 || status === 429 || status >= 500;
}

function isRunGoing(run: JsonRecord) {
  return run.status === "PENDING" || run.status === "RUNNING";
}

export async function waitForRun(call: {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  runId: string;
  waitMs: number;
  signal?: AbortSignal;
}): Promise<JsonRecord> {
  const deadline = Date.now() + call.waitMs;
  for (let poll = 0; ; poll++) {
    let failure: unknown = null;
    try {
      const run = await callTinyfish({
        http: call.http,
        values: call.values,
        signal: call.signal,
        request: {
          url: `${agentBase}/runs/${encodeURIComponent(call.runId)}`,
          query: { screenshots: "none", html: "none" },
          timeoutMs: statusTimeoutMs,
        },
      });
      if (!isRunGoing(run)) return run;
    } catch (error) {
      if (call.signal?.aborted || !isTransient(error)) throw error;
      failure = error;
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      if (failure) throw failure;
      throw new Error(
        `TinyFish was still working after ${Math.round(call.waitMs / 1000)} seconds, so the node stopped waiting. The run was not stopped.`,
      );
    }
    await sleep(
      Math.min(pollSteps[Math.min(poll, pollSteps.length - 1)] ?? 5000, left),
      call.signal,
    );
  }
}
