import type { JsonValue } from "../../graph.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type MeilisearchRequest = Omit<PluginHttpRequest, "url"> & {
  path: string;
  params?: URLSearchParams;
};

export type MeilisearchCall = {
  http: PluginHttp;
  values: InstallValues | null | undefined;
};

const maxDetailLength = 500;

const filterCodes = new Set([
  "invalid_search_filter",
  "invalid_document_filter",
  "invalid_similar_filter",
  "invalid_facet_search_filter",
]);
const sortCodes = new Set(["invalid_search_sort", "invalid_document_sort"]);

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

export function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

const privateSuffixes = [".localhost", ".local", ".internal", ".lan", ".home.arpa"];
const privateIpv4Pattern =
  /^(10|127|192\.168|169\.254|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./;
const privateIpv6Pattern = /^\[(::1\]|f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/;

// Judged by name alone, because this file is also bundled for the browser and cannot look up DNS.
function isPrivateHost(hostname: string) {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host.startsWith("[")) return privateIpv6Pattern.test(host);
  if (/^[\d.]+$/.test(host)) return privateIpv4Pattern.test(host);
  return !host.includes(".") || privateSuffixes.some((suffix) => host.endsWith(suffix));
}

export function instanceUrlOf(values: InstallValues | null | undefined) {
  const raw = (values?.url ?? "").trim();
  if (!raw) throw new Error("The plugin has no instance URL.");
  const example = "It looks like https://ms-abc123.meilisearch.io.";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${raw} is not a valid instance URL. ${example}`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(`The instance URL must start with https:// or http://. ${example}`);
  }
  if (url.protocol === "http:" && !isPrivateHost(url.hostname)) {
    throw new Error(
      `The API key would be sent to ${url.host} without encryption. Start the instance URL with https://. http:// only works for a server on a private network or this machine.`,
    );
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("The instance URL cannot contain a username, password, query or #.");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

export function keyOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim();
  if (!key) throw new Error("The plugin has no API key.");
  return key;
}

export function requestOf(
  values: InstallValues | null | undefined,
  request: MeilisearchRequest,
): PluginHttpRequest {
  const { path, params, headers, ...rest } = request;
  const search = params?.toString();
  return {
    ...rest,
    url: `${instanceUrlOf(values)}${path}${search ? `?${search}` : ""}`,
    headers: { Authorization: `Bearer ${keyOf(values)}`, ...headers },
    sameOrigin: true,
  };
}

export function hintedMessageOf(message: string, code: string | null) {
  const detail = message.slice(0, maxDetailLength);
  const sentence = /[.!?]$/.test(detail) ? detail : `${detail}.`;
  if (code === "index_not_found") {
    return `${sentence} Check the index UID, or create the index with Create Index.`;
  }
  if (code && filterCodes.has(code)) {
    return `${sentence} If the attribute is not filterable, add it to filterableAttributes with Update Settings.`;
  }
  if (code && sortCodes.has(code)) {
    return `${sentence} If the attribute is not sortable, add it to sortableAttributes with Update Settings.`;
  }
  return sentence;
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") {
    const line = body.trim().replace(/\s+/g, " ");
    return !line || line.startsWith("<") ? null : line.slice(0, maxDetailLength);
  }
  return stringOf(recordOf(body).message);
}

export function codeOf(body: JsonValue) {
  return stringOf(recordOf(body).code);
}

export function failureOf(status: number, body: JsonValue) {
  const code = codeOf(body);
  if (status === 401 || code === "missing_authorization_header") {
    return "Meilisearch did not receive a valid API key. Update the plugin with a current key.";
  }
  if (status === 403) {
    return "Meilisearch refused the API key for this request. Check that the key is correct and not expired, and that it has the action and the index this node needs.";
  }
  if (status === 429) return "Meilisearch is receiving too many requests. Try again in a moment.";
  const detail = detailOf(body);
  return detail
    ? `Meilisearch rejected the request: ${hintedMessageOf(detail, code)} (status ${status})`
    : `Meilisearch rejected the request with status ${status}.`;
}

export async function sendMeilisearch(call: MeilisearchCall, request: MeilisearchRequest) {
  return call.http.request({ ...requestOf(call.values, request), failOnErrorStatus: false });
}

export async function callMeilisearch(call: MeilisearchCall, request: MeilisearchRequest) {
  const response = await sendMeilisearch(call, request);
  if (response.status >= 300) throw new Error(failureOf(response.status, response.body));
  return response.body;
}
