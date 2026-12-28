import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type SendgridCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  path: string;
  request?: Omit<PluginHttpRequest, "url">;
  missing?: string;
  allowMissing?: boolean;
  signal?: AbortSignal;
};

export const regions = ["global", "eu"] as const;

export const globalHost = "api.sendgrid.com";

export const euHost = "api.eu.sendgrid.com";

export const maxListResults = 1000;

const rateLimitWaitMs = 1000;
const maxRetryWaitMs = 5000;
const maxRetries = 2;

const keyFailure =
  "SendGrid did not accept the API key. Create a new key in SendGrid under Settings, API Keys, then update the plugin. A key of an EU subuser needs the EU region.";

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

export function keyOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("The plugin has no API key.");
  return key;
}

export function baseOf(values: InstallValues | null | undefined) {
  return `https://${values?.region === "eu" ? euHost : globalHost}/v3`;
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim().slice(0, 300) || null;
  if (!isRecord(body)) return null;
  const messages = listOf(body.errors)
    .map((error) => {
      if (!isRecord(error)) return null;
      const message = stringOf(error.message)?.trim().replace(/\.+$/, "") ?? null;
      const field = stringOf(error.field);
      return message && field ? `${message} (${field})` : message;
    })
    .filter((message): message is string => Boolean(message));
  return messages.length > 0 ? messages.join("; ").slice(0, 500) : null;
}

function retryDelayOf(response: HttpResponseOutput, now: number) {
  const seconds = Number(response.headers["retry-after"]);
  if (Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds * 1000);
  const reset = Number(response.headers["x-ratelimit-reset"]);
  const wait = Number.isFinite(reset) && reset > 0 ? reset * 1000 - now : 0;
  return wait > 0 ? wait : rateLimitWaitMs;
}

function isRetryable(response: HttpResponseOutput, method: string) {
  if (response.status === 429) return true;
  return method === "GET" && [502, 503, 504].includes(response.status);
}

function failureOf(response: HttpResponseOutput, call: SendgridCall) {
  const { status } = response;
  const detail = detailOf(response.body);
  if (status === 401) return keyFailure;
  if (status === 403) {
    return `SendGrid refused the request${detail ? `: ${detail}` : ""}. The API key may lack the permission for this, or the sender is not verified.`;
  }
  if (status === 404) {
    return `SendGrid could not find ${call.missing ?? "that item"}. Check the ID, and that the API key belongs to the account that has it.`;
  }
  if (status === 429) {
    return "SendGrid is rate limiting these requests. Try again in a moment.";
  }
  return detail
    ? `SendGrid rejected the request: ${detail} (status ${status}).`
    : `SendGrid rejected the request with status ${status}.`;
}

export async function callSendgrid(call: SendgridCall): Promise<HttpResponseOutput> {
  const headers = { Authorization: `Bearer ${keyOf(call.values)}` };
  const method = call.request?.method ?? "GET";
  for (let attempt = 0; ; attempt++) {
    const response = await call.http.request({
      ...call.request,
      url: `${baseOf(call.values)}${call.path}`,
      headers: { ...headers, ...call.request?.headers },
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response;
    if (response.status === 404 && call.allowMissing) return response;
    const delay = retryDelayOf(response, Date.now());
    const canRetry =
      attempt < maxRetries && isRetryable(response, method) && delay <= maxRetryWaitMs;
    if (!canRetry) throw new Error(failureOf(response, call));
    await sleep(delay, call.signal);
  }
}
