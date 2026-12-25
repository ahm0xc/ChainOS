import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type ExaCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: PluginHttpRequest;
  missing?: string;
  conflict?: string;
  allowMissing?: boolean;
  explain?: (status: number, body: JsonValue) => string | null;
  signal?: AbortSignal;
};

export const apiBase = "https://api.exa.ai";

export const maxTimeoutSeconds = 300;

export const maxWaitSeconds = 600;

export const agentRunsBase = `${apiBase}/agent/runs`;

export const websetsBase = `${apiBase}/websets/v0`;

const timeoutMarginMs = 10_000;
const maxRateLimitWaitMs = 5000;
const pollSteps = [2000, 2000, 3000, 5000];
export const readTimeoutMs = 30_000;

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

export function headersOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("The plugin has no API key.");
  return { "x-api-key": key };
}

export function httpTimeoutOf(seconds: number) {
  return seconds * 1000 + timeoutMarginMs;
}

export function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim() || null;
  if (!isRecord(body)) return null;
  if (isRecord(body.error)) return stringOf(body.error.message) ?? stringOf(body.error.code);
  return stringOf(body.message) ?? stringOf(body.error);
}

function tagOf(body: JsonValue) {
  if (!isRecord(body)) return null;
  if (isRecord(body.error)) return stringOf(body.error.code) ?? stringOf(body.error.type);
  const error = stringOf(body.error);
  return stringOf(body.tag) ?? (error && /^[A-Z0-9_]+$/.test(error) ? error : null);
}

function paymentFailureOf(tag: string | null) {
  if (tag === "X402_PAYMENT_REQUIRED") {
    return "Exa did not receive an API key. Update the plugin with your key.";
  }
  if (tag === "API_KEY_BUDGET_EXCEEDED") {
    return "This API key has used up its spending limit in Exa. Raise the limit in the Exa dashboard, or use another key.";
  }
  if (tag === "TEAM_BUDGET_EXCEEDED") {
    return "The Exa team has used up its spending limit. Raise the limit in the Exa dashboard.";
  }
  return "The Exa account has run out of credits. Add credits or upgrade the plan in the Exa dashboard.";
}

export function failureOf(status: number, body: JsonValue, missing?: string, conflict?: string) {
  const detail = detailOf(body);
  if (status === 401) {
    return "Exa did not accept the API key. Update the plugin with a current key.";
  }
  if (status === 402) return paymentFailureOf(tagOf(body));
  if (status === 403) {
    return detail
      ? `Exa refused the request: ${detail}`
      : "Exa refused the request. The plan may not include this feature.";
  }
  if (status === 404) {
    return `Exa could not find ${missing ?? "that resource"}.${detail ? ` ${detail}` : ""}`;
  }
  if (status === 409 && conflict) return conflict;
  if (status === 409) {
    return detail
      ? `Exa could not do this right now: ${detail}`
      : "Exa could not do this right now, because of the state the resource is in.";
  }
  if (status === 429) {
    return "Exa is rate limiting these requests, or too many run at once. Try again in a moment.";
  }
  if (status === 503) {
    return "Exa is overloaded right now and did not run the request. Try again in a moment.";
  }
  if (status === 504) {
    return "Exa ran out of time on this request. Try again, or ask for less.";
  }
  if (status >= 500) {
    return `Exa had a problem on its side (status ${status}). Try again in a moment.`;
  }
  return detail
    ? `Exa rejected the request: ${detail} (status ${status}).`
    : `Exa rejected the request with status ${status}.`;
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

export function statusOf(error: unknown) {
  const status = error instanceof Error && "status" in error ? error.status : null;
  return typeof status === "number" ? status : null;
}

function exaError(call: ExaCall, status: number, body: JsonValue) {
  const message =
    call.explain?.(status, body) ?? failureOf(status, body, call.missing, call.conflict);
  return Object.assign(new Error(message), { status });
}

export async function callExa(call: ExaCall): Promise<JsonRecord> {
  const headers = headersOf(call.values);
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      headers: { ...headers, ...call.request.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return isRecord(response.body) ? response.body : {};
    if (response.status === 404 && call.allowMissing) return {};
    const delay = retryDelayOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw exaError(call, response.status, response.body);
    await sleep(delay, call.signal);
  }
}

function isTransient(error: unknown) {
  const status = statusOf(error);
  return status === null || status === 408 || status === 429 || status >= 500;
}

export function keepingId(hint: string) {
  return (error: unknown): never => {
    if (!(error instanceof Error)) throw error;
    throw new Error(`${error.message} ${hint}`, { cause: error });
  };
}

export async function pollUntil<T>(input: {
  read: () => Promise<T>;
  isRunning: (body: T) => boolean;
  waitMs: number;
  pollMs?: number[];
  signal?: AbortSignal;
}): Promise<T> {
  const steps = input.pollMs ?? pollSteps;
  const deadline = Date.now() + input.waitMs;
  let last: { body: T } | null = null;
  for (let poll = 0; ; poll++) {
    let failure: unknown = null;
    try {
      last = { body: await input.read() };
      if (!input.isRunning(last.body)) return last.body;
    } catch (error) {
      if (input.signal?.aborted || !isTransient(error)) throw error;
      failure = error;
    }
    const left = deadline - Date.now();
    if (left <= 0) {
      if (last) return last.body;
      throw failure;
    }
    await sleep(Math.min(steps[Math.min(poll, steps.length - 1)] ?? 5000, left), input.signal);
  }
}

type ReadCall = Omit<ExaCall, "request" | "missing" | "conflict"> & {
  id: string;
  waitMs: number;
  pollMs?: number[];
};

export function isAgentRunning(run: JsonRecord) {
  return run.status === "queued" || run.status === "running";
}

export function isWebsetRunning(webset: JsonRecord) {
  return webset.status === "pending" || webset.status === "running";
}

export function readAgentRun(call: ReadCall) {
  const read = () =>
    callExa({
      http: call.http,
      values: call.values,
      signal: call.signal,
      missing: "that agent run",
      request: {
        url: `${agentRunsBase}/${encodeURIComponent(call.id)}`,
        timeoutMs: readTimeoutMs,
      },
    });
  return pollUntil({
    read,
    isRunning: isAgentRunning,
    waitMs: call.waitMs,
    pollMs: call.pollMs,
    signal: call.signal,
  });
}

export async function readWebset(call: ReadCall & { items: boolean }) {
  const url = `${websetsBase}/websets/${encodeURIComponent(call.id)}`;
  const read = (expand: boolean) =>
    callExa({
      http: call.http,
      values: call.values,
      signal: call.signal,
      missing: "that webset",
      request: { url: expand ? `${url}?expand=items` : url, timeoutMs: readTimeoutMs },
    });
  if (call.waitMs <= 0) return read(call.items);
  const webset = await pollUntil({
    read: () => read(false),
    isRunning: isWebsetRunning,
    waitMs: call.waitMs,
    pollMs: call.pollMs,
    signal: call.signal,
  });
  return call.items ? read(true) : webset;
}
