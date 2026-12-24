import type { JsonValue } from "../../graph.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type SupabaseRequest = Omit<PluginHttpRequest, "url"> & {
  path: string;
  params?: URLSearchParams;
};

const maxDetailLength = 300;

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

export function projectUrlOf(values: InstallValues | null | undefined) {
  const raw = (values?.url ?? "").trim();
  if (!raw) throw new Error("The plugin has no project URL.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(
      `${raw} is not a valid project URL. It looks like https://abcdefgh.supabase.co.`,
    );
  }
  if (url.protocol !== "https:") throw new Error("The project URL must start with https://.");
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("The project URL cannot contain a username, password, query or #.");
  }
  const path = url.pathname.replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
  return `${url.origin}${path}`;
}

export function keyOf(values: InstallValues | null | undefined) {
  const key = (values?.apiKey ?? "").trim();
  if (!key) throw new Error("The plugin has no API key.");
  if (key.startsWith("sb_publishable_")) {
    throw new Error(
      "That is the publishable key. Use a secret key (sb_secret_...) or the service_role key.",
    );
  }
  return key;
}

function authHeadersOf(values: InstallValues | null | undefined) {
  const key = keyOf(values);
  return { apikey: key, Authorization: `Bearer ${key}` };
}

function mergeHeaders(base: Record<string, string>, extra: Record<string, string> = {}) {
  const replaced = new Set(Object.keys(extra).map((name) => name.toLowerCase()));
  return {
    ...Object.fromEntries(
      Object.entries(base).filter(([name]) => !replaced.has(name.toLowerCase())),
    ),
    ...extra,
  };
}

export function requestOf(
  values: InstallValues | null | undefined,
  request: SupabaseRequest,
): PluginHttpRequest {
  const { path, params, headers, ...rest } = request;
  const search = params?.toString();
  return {
    ...rest,
    url: `${projectUrlOf(values)}${path}${search ? `?${search}` : ""}`,
    headers: mergeHeaders(authHeadersOf(values), headers),
    sameOrigin: true,
  };
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") {
    const line = body.trim().replace(/\s+/g, " ");
    return !line || line.startsWith("<") ? null : line.slice(0, maxDetailLength);
  }
  if (!isRecord(body)) return null;
  const message =
    stringOf(body.message) ??
    stringOf(body.msg) ??
    stringOf(body.error_description) ??
    stringOf(body.error);
  if (!message) return null;
  const hint = stringOf(body.hint);
  return (hint ? `${message} ${hint}` : message).slice(0, maxDetailLength);
}

export function failureOf(status: number, body: JsonValue) {
  const detail = detailOf(body);
  if (status === 401) {
    return "Supabase did not accept the API key. Update the plugin with a current secret or service_role key.";
  }
  if (status === 403) {
    return detail
      ? `Supabase refused the request: ${detail}. Check that the plugin uses a secret or service_role key.`
      : "Supabase refused the request. Check that the plugin uses a secret or service_role key.";
  }
  if (status === 429) return "Supabase is rate limiting these requests. Try again in a moment.";
  return detail
    ? `Supabase rejected the request: ${detail} (status ${status}).`
    : `Supabase rejected the request with status ${status}.`;
}

export async function callSupabase(call: {
  http: PluginHttp;
  values: InstallValues | null | undefined;
  request: SupabaseRequest;
}) {
  const response = await call.http.request({
    ...requestOf(call.values, call.request),
    failOnErrorStatus: false,
  });
  if (response.status >= 300) throw new Error(failureOf(response.status, response.body));
  return response;
}
