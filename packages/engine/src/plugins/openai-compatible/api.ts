import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";
import { isRecord, numberOf, stringOf } from "../openrouter/api.ts";
import type { JsonRecord } from "../openrouter/api.ts";

export const maxTimeoutSeconds = 600;

const headerNamePattern = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const schemePattern = /^[a-z][a-z0-9+.-]*:/i;
const encodedSlashPattern = /%(2f|5c)/i;
const reservedHeaders = new Set([
  "content-type",
  "content-length",
  "transfer-encoding",
  "host",
  "connection",
]);
const maxDetailLength = 300;

export type Endpoint = { url: URL; host: string };

export type ApiRequest = Omit<PluginHttpRequest, "url"> & { path: string };

export type ApiCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: ApiRequest;
};

export function endpointOf(values: InstallValues | null | undefined): Endpoint {
  const raw = (values?.baseUrl ?? "").trim();
  if (!raw) throw new Error("The plugin has no base URL.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(
      `${raw} is not a valid base URL. It looks like https://api.openai.com/v1, with http:// or https:// at the start.`,
    );
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`The base URL must start with https:// or http://, not ${url.protocol}//.`);
  }
  if (url.username || url.password) {
    throw new Error("Put the key in the API key field, not in the base URL.");
  }
  if ([...url.searchParams.keys()].some((name) => name.toLowerCase() !== "api-version")) {
    throw new Error(
      "The base URL cannot have a query string other than api-version. Put a key in the API key field, or in Extra headers.",
    );
  }
  url.hash = "";
  url.pathname = url.pathname.replace(/\/+$/, "");
  return { url, host: url.host };
}

function hasDotSegment(path: string) {
  return path.split("/").some((segment) => {
    let decoded = segment;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return true;
    }
    return decoded === "." || decoded === "..";
  });
}

export function urlOf(endpoint: Endpoint, path: string) {
  const trimmed = path.trim();
  if (schemePattern.test(trimmed) || trimmed.startsWith("//") || trimmed.includes("\\")) {
    throw new Error(`${trimmed} is not a path. Enter a path under the base URL, such as /models.`);
  }
  if (encodedSlashPattern.test(trimmed)) {
    throw new Error(`${trimmed} cannot contain an encoded slash or backslash, such as %2F.`);
  }
  if (/[?#]/.test(trimmed)) {
    throw new Error("Put query parameters in Query, not in the path.");
  }
  const relative = trimmed.replace(/^\/+/, "");
  if (hasDotSegment(relative)) {
    throw new Error(`${trimmed} cannot contain . or .. segments.`);
  }
  const base = endpoint.url;
  const basePath = base.pathname.replace(/\/+$/, "");
  const target = new URL(base.toString());
  target.pathname = `${basePath}/${relative}`;
  const isUnder =
    target.pathname === basePath ||
    target.pathname === `${basePath}/` ||
    target.pathname.startsWith(`${basePath}/`);
  if (target.origin !== base.origin || !isUnder) {
    throw new Error(`${trimmed} leads outside the base URL.`);
  }
  return target.toString();
}

export function extraHeadersOf(values: InstallValues | null | undefined): Record<string, string> {
  const raw = (values?.headers ?? "").trim();
  if (!raw) return {};
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(raw) as JsonValue;
  } catch {
    throw new Error(
      'The extra headers are not valid JSON. Write them as an object, such as { "X-Team": "sales" }.',
    );
  }
  if (!isRecord(parsed)) throw new Error("The extra headers must be a JSON object.");
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(parsed)) {
    if (!headerNamePattern.test(name)) throw new Error(`${name} is not a valid header name.`);
    if (reservedHeaders.has(name.toLowerCase())) {
      throw new Error(`${name} cannot be an extra header. The plugin sets it for each request.`);
    }
    if (typeof value !== "string" && typeof value !== "number") {
      throw new Error(`The header ${name} must have a text value.`);
    }
    const text = String(value);
    if (/[\r\n\0]/.test(text)) {
      throw new Error(`The header ${name} has a line break or null character in its value.`);
    }
    headers[name] = text;
  }
  return headers;
}

function mergeHeaders(...sources: (Record<string, string> | undefined)[]) {
  const merged: Record<string, string> = {};
  const names = new Map<string, string>();
  for (const source of sources) {
    for (const [name, value] of Object.entries(source ?? {})) {
      const previous = names.get(name.toLowerCase());
      if (previous !== undefined) delete merged[previous];
      names.set(name.toLowerCase(), name);
      merged[name] = value;
    }
  }
  return merged;
}

export function headersOf(values: InstallValues | null | undefined): Record<string, string> {
  const key = (values?.apiKey ?? "").trim().replace(/^Bearer\s+/i, "");
  return mergeHeaders(key ? { Authorization: `Bearer ${key}` } : {}, extraHeadersOf(values));
}

function clip(text: string) {
  const line = text.trim().replace(/\s+/g, " ");
  if (!line || line.startsWith("<")) return null;
  return line.length > maxDetailLength ? `${line.slice(0, maxDetailLength)}...` : line;
}

export function detailOf(body: JsonValue): string | null {
  if (typeof body === "string") return clip(body);
  if (!isRecord(body)) return null;
  const error = body.error;
  if (isRecord(error)) {
    const message = stringOf(error.message);
    if (message) return clip(message);
  }
  const text = stringOf(error) ?? stringOf(body.message) ?? stringOf(body.detail);
  if (text) return clip(text);
  if (Array.isArray(body.detail) && isRecord(body.detail[0])) {
    const message = stringOf(body.detail[0].msg);
    if (message) return clip(message);
  }
  return null;
}

function failureOf(host: string, status: number, body: JsonValue) {
  const detail = detailOf(body);
  if (status === 401) {
    return detail
      ? `${host} did not accept the API key: ${detail}`
      : `${host} did not accept the API key. Update the plugin with a current key.`;
  }
  if (status === 404 && !detail) {
    return `${host} has no such endpoint. Check the base URL, and that the server supports this kind of request.`;
  }
  if (status === 408 && !detail) return `${host} timed out while waiting for the model.`;
  if (status === 429) {
    return detail
      ? `${host} is rate limiting these requests: ${detail}`
      : `${host} is rate limiting these requests. Try again in a moment.`;
  }
  return detail
    ? `${host} rejected the request: ${detail} (status ${status}).`
    : `${host} rejected the request with status ${status}.`;
}

function prepared({ values, request }: Omit<ApiCall, "http">) {
  const endpoint = endpointOf(values);
  const { path, ...rest } = request;
  return {
    endpoint,
    input: {
      ...rest,
      url: urlOf(endpoint, path),
      headers: mergeHeaders(headersOf(values), rest.headers),
      failOnErrorStatus: false,
      sameOrigin: true,
    } satisfies PluginHttpRequest,
  };
}

export async function sendApi(call: ApiCall): Promise<HttpResponseOutput> {
  const { input } = prepared(call);
  return call.http.request(input);
}

function assertNoError(host: string, body: JsonValue) {
  if (!isRecord(body) || !("error" in body) || body.error === null) return;
  const detail = detailOf({ error: body.error });
  if (detail) throw new Error(`${host} reported an error: ${detail}`);
}

export function assertOk(host: string, response: HttpResponseOutput) {
  if (response.status >= 400) throw new Error(failureOf(host, response.status, response.body));
}

export async function callApi(call: ApiCall): Promise<JsonValue> {
  const { endpoint, input } = prepared(call);
  const response = await call.http.request(input);
  assertOk(endpoint.host, response);
  assertNoError(endpoint.host, response.body);
  return response.body;
}

export async function downloadApi(call: ApiCall): Promise<HttpBytesResponse> {
  const { endpoint, input } = prepared(call);
  const response = await call.http.download(input);
  assertOk(endpoint.host, response);
  return response;
}

export function hostOf(values: InstallValues | null | undefined) {
  return endpointOf(values).host;
}

export function usageOf(body: JsonRecord): JsonValue {
  const usage = isRecord(body.usage) ? body.usage : {};
  return {
    promptTokens: numberOf(usage.prompt_tokens),
    completionTokens: numberOf(usage.completion_tokens),
    totalTokens: numberOf(usage.total_tokens),
  };
}

export function dataOf(body: JsonValue): JsonValue[] {
  const data = isRecord(body) ? body.data : null;
  return Array.isArray(data) ? data : [];
}
