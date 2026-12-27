import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { HttpMethod, InstallValues, PluginHttp } from "../contract.ts";
import { cacheToken } from "../token-cache.ts";
import type { CachedToken } from "../token-cache.ts";

export type JsonRecord = { [key: string]: JsonValue };

export type HubspotCall = {
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  signal?: AbortSignal;
};

export type HubspotRequest = {
  method?: HttpMethod;
  path: string;
  query?: Record<string, string>;
  json?: JsonValue;
  missing?: string;
};

type Credentials = { clientId: string; clientSecret: string; refreshToken: string };

export const apiHost = "api.hubapi.com";

export const apiBase = `https://${apiHost}`;

export const authorizeUrl = "https://app.hubspot.com/oauth/authorize";

export const tokenUrl = `${apiBase}/oauth/v3/token`;

export const searchPageSize = 200;

export const listPageSize = 100;

// HubSpot refuses to page a search past its first 10,000 results.
export const maxSearchResults = 10_000;

const refreshMarginMs = 60_000;
const rateLimitWaitMs = 2500;
const maxRetryWaitMs = 10_000;
const maxRetries = 2;
const reconnectHint = "Open Plugins, choose Reconnect on this plugin, and connect it again.";

const tokenCache = new Map<string, CachedToken>();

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

function credentialsOf(installed: InstallValues | null | undefined): Credentials {
  const clientId = installed?.clientId?.trim() ?? "";
  const clientSecret = installed?.clientSecret?.trim() ?? "";
  const refreshToken = installed?.refreshToken?.trim() ?? "";
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(`This plugin is not connected to HubSpot. ${reconnectHint}`);
  }
  return { clientId, clientSecret, refreshToken };
}

function cacheKeyOf(credentials: Credentials) {
  return `${credentials.clientId}:${credentials.clientSecret}:${credentials.refreshToken}`;
}

function tokenFailureOf(response: HttpResponseOutput) {
  const body = recordOf(response.body);
  const code = stringOf(body.status) ?? stringOf(body.error) ?? "";
  if (/BAD_REFRESH_TOKEN|invalid_grant/i.test(code)) {
    return `HubSpot no longer accepts this connection. The app may have been uninstalled from the account. ${reconnectHint}`;
  }
  if (/BAD_CLIENT|invalid_client/i.test(code)) {
    return `HubSpot did not accept the client ID and client secret. ${reconnectHint}`;
  }
  return `HubSpot did not give the plugin an access token (status ${response.status}). ${reconnectHint}`;
}

export async function accessTokenOf(http: PluginHttp, installed: InstallValues | null | undefined) {
  const credentials = credentialsOf(installed);
  const key = cacheKeyOf(credentials);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt - Date.now() > refreshMarginMs) return cached.token;
  const response = await http.request({
    method: "POST",
    url: tokenUrl,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      refresh_token: credentials.refreshToken,
    }).toString(),
    failOnErrorStatus: false,
  });
  const body = response.body;
  if (response.status >= 400 || !isRecord(body) || typeof body.access_token !== "string") {
    tokenCache.delete(key);
    throw new Error(tokenFailureOf(response));
  }
  const seconds = typeof body.expires_in === "number" ? body.expires_in : 1800;
  cacheToken(tokenCache, key, { token: body.access_token, expiresAt: Date.now() + seconds * 1000 });
  return body.access_token;
}

function forgetAccessToken(installed: InstallValues | null | undefined) {
  tokenCache.delete(cacheKeyOf(credentialsOf(installed)));
}

function detailOf(body: JsonValue) {
  if (typeof body === "string") return body.trim().slice(0, 300) || null;
  const record = recordOf(body);
  const message = stringOf(record.message)?.trim().replace(/\.+$/, "") ?? null;
  const extra = listOf(record.errors)
    .flatMap((item) => {
      const text = stringOf(recordOf(item).message)?.trim().replace(/\.+$/, "");
      return text && text !== message ? [text] : [];
    })
    .slice(0, 3);
  return [message, ...extra].filter(Boolean).join(". ") || null;
}

function missingScopesOf(body: JsonValue) {
  const record = recordOf(body);
  if (stringOf(record.category) !== "MISSING_SCOPES") return null;
  const context = recordOf(recordOf(listOf(record.errors)[0]).context);
  const names = listOf(context.requiredGranularScopes ?? context.requiredScopes).filter(
    (item): item is string => typeof item === "string",
  );
  return names;
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds * 1000) : rateLimitWaitMs;
}

function isDailyLimit(response: HttpResponseOutput) {
  return stringOf(recordOf(response.body).policyName) === "DAILY";
}

function isRetryable(response: HttpResponseOutput, method: HttpMethod) {
  if (response.status === 429) return !isDailyLimit(response);
  return method === "GET" && [502, 503, 504].includes(response.status);
}

function failureOf(response: HttpResponseOutput, missing: string | undefined) {
  const { status, body } = response;
  const detail = detailOf(body);
  const scopes = missingScopesOf(body);
  if (status === 401) return `HubSpot did not accept the connection. ${reconnectHint}`;
  if (status === 403 && scopes) {
    return scopes.length > 0
      ? `The HubSpot app is missing the ${scopes.join(", ")} scope. Add it to the app, then choose Reconnect on this plugin.`
      : "The HubSpot app is missing a scope this needs. Add the scopes from the setup guide to the app, then choose Reconnect on this plugin.";
  }
  if (status === 403) {
    return `HubSpot refused the request${detail ? `: ${detail}` : ""}. The account's plan or the user's permissions may not allow it.`;
  }
  if (status === 404) {
    return `HubSpot could not find ${missing ?? "that record"}. Check the ID, and that it has not been deleted.`;
  }
  if (status === 429) {
    return isDailyLimit(response)
      ? "The HubSpot account has used up its API calls for today."
      : "HubSpot is rate limiting these requests. Try again in a moment.";
  }
  return detail
    ? `HubSpot rejected the request: ${detail} (status ${status}).`
    : `HubSpot rejected the request with status ${status}.`;
}

export function statusOf(error: unknown) {
  return error instanceof Error && "status" in error ? error.status : null;
}

export async function requestHubspot(
  call: HubspotCall,
  request: HubspotRequest,
): Promise<HttpResponseOutput> {
  const method = request.method ?? "GET";
  let refreshed = false;
  for (let attempt = 0; ; attempt++) {
    const token = await accessTokenOf(call.http, call.installed);
    const response = await call.http.request({
      method,
      url: `${apiBase}${request.path}`,
      headers: { Authorization: `Bearer ${token}` },
      ...(request.query ? { query: request.query } : {}),
      ...(request.json !== undefined ? { json: request.json } : {}),
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response;
    if (response.status === 401 && !refreshed) {
      refreshed = true;
      forgetAccessToken(call.installed);
      continue;
    }
    const delay = retryDelayOf(response);
    const canRetry =
      attempt < maxRetries && isRetryable(response, method) && delay <= maxRetryWaitMs;
    if (!canRetry) {
      throw Object.assign(new Error(failureOf(response, request.missing)), {
        status: response.status,
      });
    }
    await sleep(delay, call.signal);
  }
}

export async function callHubspot(call: HubspotCall, request: HubspotRequest) {
  return (await requestHubspot(call, request)).body;
}

function nextAfterOf(body: JsonValue) {
  return stringOf(recordOf(recordOf(recordOf(body).paging).next).after);
}

export async function listAll(
  call: HubspotCall,
  request: HubspotRequest,
  max: number,
): Promise<{ items: JsonValue[]; hasMore: boolean }> {
  const items: JsonValue[] = [];
  let after: string | null = null;
  for (;;) {
    const limit = String(Math.min(listPageSize, Math.max(1, max - items.length)));
    const body = await callHubspot(call, {
      ...request,
      query: { ...request.query, limit, ...(after ? { after } : {}) },
    });
    const rows = listOf(recordOf(body).results);
    items.push(...rows);
    after = nextAfterOf(body);
    if (items.length >= max) {
      return { items: items.slice(0, max), hasMore: Boolean(after) || items.length > max };
    }
    if (!after || rows.length === 0) return { items, hasMore: false };
  }
}

export async function searchAll(
  call: HubspotCall,
  request: { path: string; body: JsonRecord; missing?: string },
  max: number,
): Promise<{ items: JsonValue[]; hasMore: boolean; total: number | null }> {
  const items: JsonValue[] = [];
  let after: string | null = null;
  let total: number | null = null;
  for (;;) {
    const limit = Math.min(searchPageSize, Math.max(1, max - items.length));
    const body = await callHubspot(call, {
      method: "POST",
      path: request.path,
      missing: request.missing,
      json: { ...request.body, limit, ...(after ? { after } : {}) },
    });
    const rows = listOf(recordOf(body).results);
    items.push(...rows);
    total = numberOf(recordOf(body).total) ?? total;
    after = nextAfterOf(body);
    if (items.length >= max) {
      return { items: items.slice(0, max), hasMore: Boolean(after) || items.length > max, total };
    }
    if (!after || rows.length === 0) return { items, hasMore: false, total };
  }
}

export async function accountOf(http: PluginHttp, installed: InstallValues | null | undefined) {
  const { clientId, clientSecret } = credentialsOf(installed);
  const token = await accessTokenOf(http, installed);
  const response = await http.request({
    method: "POST",
    url: `${tokenUrl}/introspect`,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      token_type_hint: "access_token",
      token,
    }).toString(),
    failOnErrorStatus: false,
  });
  const body = recordOf(response.body);
  if (response.status >= 400) {
    throw new Error(`HubSpot did not say which account this is (status ${response.status}).`);
  }
  const hubId = numberOf(body.hub_id) ?? stringOf(body.hub_id);
  const name = stringOf(body.user) ?? stringOf(body.hub_domain) ?? "HubSpot account";
  return hubId === null ? name : `${name} (hub ${hubId})`;
}

export function hubIdOf(installed: InstallValues | null | undefined) {
  return /\(hub (\d+)\)$/.exec(installed?.account ?? "")?.[1] ?? null;
}
