import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { HttpAuthContext, HttpMethod, InstallValues, PluginHttp } from "../contract.ts";
import type { FileValue } from "../files.ts";
import { cacheToken } from "../token-cache.ts";
import type { CachedToken } from "../token-cache.ts";

export type JsonRecord = { [key: string]: JsonValue };

type Credentials = { clientId: string; clientSecret: string; refreshToken: string };

export type GoogleFailure = {
  status: number;
  text: string;
  detail: string | null;
  scope: string;
};

export type GoogleService = {
  name: string;
  apiName: string;
  baseUrl: string;
  notFound: string;
  explain?: (failure: GoogleFailure) => string | null;
};

export type GoogleRequest = {
  method?: HttpMethod;
  path?: string;
  base?: string;
  url?: string;
  query?: Record<string, string | string[]>;
  headers?: Record<string, string>;
  json?: JsonValue;
  bodyBytes?: Uint8Array;
  timeoutMs?: number;
};

type Delivery = "json" | "bytes" | { name: string; mimeType?: string };

type GoogleResponse = HttpBytesResponse & { file?: FileValue | null };

export type GoogleCall = {
  service: GoogleService;
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  scope: string;
  signal?: AbortSignal;
  request: GoogleRequest;
};

export const googleAuthorizeUrl = "https://accounts.google.com/o/oauth2/v2/auth";
export const googleTokenUrl = "https://oauth2.googleapis.com/token";
export const googleUserInfoUrl = "https://openidconnect.googleapis.com/v1/userinfo";

const refreshMarginMs = 60_000;
const retryDelayMs = 1500;
const reconnectHint = "Open Plugins, choose Reconnect on this plugin, and connect it again.";

const tokenCache = new Map<string, CachedToken>();

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function credentialsOf(installed: InstallValues | null | undefined): Credentials {
  const clientId = installed?.clientId?.trim() ?? "";
  const clientSecret = installed?.clientSecret?.trim() ?? "";
  const refreshToken = installed?.refreshToken?.trim() ?? "";
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(`This plugin is not connected to Google. ${reconnectHint}`);
  }
  return { clientId, clientSecret, refreshToken };
}

function cacheKeyOf(credentials: Credentials) {
  return `${credentials.clientId}:${credentials.clientSecret}:${credentials.refreshToken}`;
}

function tokenFailureOf(response: HttpResponseOutput) {
  const code =
    isRecord(response.body) && typeof response.body.error === "string" ? response.body.error : "";
  if (code === "invalid_grant") {
    return `Google no longer accepts this connection. It may have been revoked, or it expired after 7 days because your Google app is still in Testing. ${reconnectHint}`;
  }
  if (code === "invalid_client") {
    return `Google did not accept the client ID and client secret. ${reconnectHint}`;
  }
  return `Google did not give the plugin an access token (status ${response.status}). ${reconnectHint}`;
}

export async function accessTokenOf(http: PluginHttp, installed: InstallValues | null | undefined) {
  const credentials = credentialsOf(installed);
  const key = cacheKeyOf(credentials);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt - Date.now() > refreshMarginMs) return cached.token;
  const response = await http.request({
    method: "POST",
    url: googleTokenUrl,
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
  const seconds = typeof body.expires_in === "number" ? body.expires_in : 3600;
  cacheToken(tokenCache, key, { token: body.access_token, expiresAt: Date.now() + seconds * 1000 });
  return body.access_token;
}

export function forgetAccessToken(installed: InstallValues | null | undefined) {
  tokenCache.delete(cacheKeyOf(credentialsOf(installed)));
}

function urlOf(service: GoogleService, request: GoogleRequest) {
  if (request.url) return request.url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(request.query ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) params.append(key, item);
  }
  const query = params.toString();
  return `${request.base ?? service.baseUrl}${request.path ?? ""}${query ? `?${query}` : ""}`;
}

function errorOf(response: HttpResponseOutput) {
  return isRecord(response.body) && isRecord(response.body.error) ? response.body.error : null;
}

function isRateLimit(response: HttpResponseOutput) {
  if (response.status === 429 || response.status === 503) return true;
  return (
    response.status === 403 && /rateLimitExceeded/i.test(JSON.stringify(errorOf(response) ?? {}))
  );
}

function canRetry(response: HttpResponseOutput, method: HttpMethod) {
  // A 503 can arrive after Google has already done the work, so a POST is only sent again on a 429,
  // which Google answers before acting. Sending twice could deliver an email or add a row twice.
  return method === "POST" ? response.status === 429 : isRateLimit(response);
}

export function statusOf(error: unknown) {
  return error instanceof Error && "status" in error ? error.status : null;
}

export function failureOf(service: GoogleService, response: HttpResponseOutput, scope: string) {
  const error = errorOf(response);
  const detail = typeof error?.message === "string" ? error.message : null;
  const text = JSON.stringify(error ?? {});
  const explained = service.explain?.({ status: response.status, text, detail, scope });
  if (response.status === 401) {
    return explained ?? `Google did not accept the connection. ${reconnectHint}`;
  }
  if (response.status === 403 && /accessNotConfigured|SERVICE_DISABLED/.test(text)) {
    return `The ${service.apiName} is not turned on in your Google Cloud project. Enable it in the API Library, then try again.`;
  }
  if (
    response.status === 403 &&
    /SCOPE_INSUFFICIENT|insufficient authentication scopes/i.test(text)
  ) {
    return `This connection was not given permission to do this. Reconnect the plugin and include the ${scope} scope.`;
  }
  if (isRateLimit(response))
    return `${service.name} is rate limiting these requests. Try again in a moment.`;
  if (explained) return explained;
  if (response.status === 404) {
    return detail
      ? `${service.name} could not find it: ${detail}`
      : `${service.name} could not find ${service.notFound}.`;
  }
  return detail
    ? `${service.name} rejected the request: ${detail} (status ${response.status}).`
    : `${service.name} rejected the request with status ${response.status}.`;
}

async function send(
  { service, http, installed, scope, signal, request }: GoogleCall,
  delivery: Delivery,
): Promise<GoogleResponse> {
  let refreshed = false;
  let retried = false;
  for (;;) {
    const token = await accessTokenOf(http, installed);
    const method = request.method ?? "GET";
    const input = {
      method,
      url: urlOf(service, request),
      headers: { ...request.headers, Authorization: `Bearer ${token}` },
      ...(request.json !== undefined ? { json: request.json } : {}),
      ...(request.bodyBytes ? { bodyBytes: request.bodyBytes } : {}),
      ...(request.timeoutMs ? { timeoutMs: request.timeoutMs } : {}),
      failOnErrorStatus: false,
    };
    const response: GoogleResponse =
      delivery === "bytes"
        ? await http.download(input)
        : delivery === "json"
          ? { ...(await http.request(input)), bytes: null }
          : { ...(await http.downloadFile(input, delivery)), bytes: null };
    if (response.status < 400) return response;
    if (response.status === 401 && !refreshed) {
      refreshed = true;
      forgetAccessToken(installed);
      continue;
    }
    if (canRetry(response, method) && !retried) {
      retried = true;
      await sleep(retryDelayMs, signal);
      continue;
    }
    throw Object.assign(new Error(failureOf(service, response, scope)), {
      status: response.status,
    });
  }
}

export async function callGoogle(call: GoogleCall) {
  return (await send(call, "json")).body;
}

export async function requestGoogle(call: GoogleCall): Promise<HttpResponseOutput> {
  const { status, headers, body } = await send(call, "json");
  return { status, headers, body };
}

export async function downloadGoogle(call: GoogleCall) {
  const response = await send(call, "bytes");
  return { bytes: response.bytes ?? new Uint8Array(), headers: response.headers };
}

export async function downloadGoogleFile(
  call: GoogleCall,
  described: { name: string; mimeType?: string },
) {
  const { file } = await send(call, described);
  if (!file) throw new Error(`${call.service.name} did not send the file.`);
  return file;
}

export async function accountOf(http: PluginHttp, installed: InstallValues | null | undefined) {
  const token = await accessTokenOf(http, installed);
  const response = await http.request({
    url: googleUserInfoUrl,
    headers: { Authorization: `Bearer ${token}` },
    failOnErrorStatus: false,
  });
  const email =
    response.status < 400 && isRecord(response.body) && typeof response.body.email === "string"
      ? response.body.email
      : null;
  if (!email)
    throw new Error("Google did not say which account this is. Connect the plugin again.");
  return email;
}

export async function googleHttpAuth({ values, http }: HttpAuthContext) {
  return { headers: { Authorization: `Bearer ${await accessTokenOf(http, values)}` } };
}
