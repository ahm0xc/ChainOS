import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { HttpAuthContext, HttpMethod, InstallValues, PluginHttp } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import { cacheToken } from "../token-cache.ts";
import type { CachedToken } from "../token-cache.ts";

export type OutlookRequest = {
  method?: HttpMethod;
  path?: string;
  url?: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  json?: JsonValue;
};

export type OutlookService = {
  notFound: string;
  invalidId: string;
  explain?: (response: HttpResponseOutput) => string | null;
};

export type OutlookCall = {
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  saveInstalled?: SaveInstalled;
  scope: string;
  signal?: AbortSignal;
  service?: OutlookService;
  allowMissing?: boolean;
  request: OutlookRequest;
};

export type SaveInstalled = (values: InstallValues) => Promise<void>;

type Credentials = { clientId: string; clientSecret: string; refreshToken: string };

export const microsoftAuthorizeUrl =
  "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
export const microsoftTokenUrl = "https://login.microsoftonline.com/common/oauth2/v2.0/token";

export const graphRoot = "https://graph.microsoft.com/v1.0";

const graphBase = `${graphRoot}/me`;
const mailService: OutlookService = {
  notFound: "Outlook could not find that message or folder.",
  invalidId: "That is not a valid Outlook message or folder ID.",
};
const refreshMarginMs = 60_000;
const retryDelayMs = 1500;
const maxRetryDelayMs = 10_000;
const reconnectHint = "Open Plugins, choose Reconnect on this plugin, and connect it again.";

const tokenCache = new Map<string, CachedToken>();

function credentialsOf(installed: InstallValues | null | undefined): Credentials {
  const clientId = installed?.clientId?.trim() ?? "";
  const clientSecret = installed?.clientSecret?.trim() ?? "";
  const refreshToken = installed?.refreshToken?.trim() ?? "";
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(`This plugin is not connected to Microsoft. ${reconnectHint}`);
  }
  return { clientId, clientSecret, refreshToken };
}

function cacheKeyOf(credentials: Credentials) {
  return `${credentials.clientId}:${credentials.clientSecret}:${credentials.refreshToken}`;
}

function tokenFailureOf(response: HttpResponseOutput) {
  const body = isRecord(response.body) ? response.body : {};
  const code = typeof body.error === "string" ? body.error : "";
  const detail =
    typeof body.error_description === "string"
      ? (body.error_description.split(/\r?\n/)[0] ?? "")
      : "";
  if (code === "invalid_grant") {
    return `Microsoft no longer accepts this connection. It may have been revoked, the password may have changed, or it went unused for 90 days. ${reconnectHint}`;
  }
  if (code === "invalid_client") {
    return `Microsoft did not accept the client ID and client secret. Use the secret's Value, not its Secret ID, and check that it has not expired. ${detail}`.trim();
  }
  return `Microsoft did not give the plugin an access token (status ${response.status}). ${detail} ${reconnectHint}`.replace(
    /\s+/g,
    " ",
  );
}

async function accessTokenOf(
  http: PluginHttp,
  installed: InstallValues | null | undefined,
  saveInstalled?: SaveInstalled,
) {
  const credentials = credentialsOf(installed);
  const key = cacheKeyOf(credentials);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt - Date.now() > refreshMarginMs) return cached.token;
  const response = await http.request({
    method: "POST",
    url: microsoftTokenUrl,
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
  const fresh = { token: body.access_token, expiresAt: Date.now() + seconds * 1000 };
  const rotated = typeof body.refresh_token === "string" ? body.refresh_token.trim() : "";
  if (saveInstalled && rotated && rotated !== credentials.refreshToken) {
    // Microsoft replaces the refresh token on every use and the old one still expires 90 days
    // after it was issued, so the new one has to be kept or an active connection dies anyway.
    tokenCache.delete(key);
    cacheToken(tokenCache, cacheKeyOf({ ...credentials, refreshToken: rotated }), fresh);
    await saveInstalled({ refreshToken: rotated }).catch(() => undefined);
    return fresh.token;
  }
  cacheToken(tokenCache, key, fresh);
  return fresh.token;
}

function forgetAccessToken(installed: InstallValues | null | undefined) {
  tokenCache.delete(cacheKeyOf(credentialsOf(installed)));
}

function urlOf(request: OutlookRequest) {
  if (request.url) return request.url;
  const query = Object.entries(request.query ?? {})
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");
  return `${graphBase}${request.path ?? ""}${query ? `?${query}` : ""}`;
}

function errorOf(response: HttpResponseOutput) {
  return isRecord(response.body) && isRecord(response.body.error) ? response.body.error : null;
}

function isRateLimit(response: HttpResponseOutput) {
  return response.status === 429 || response.status === 503 || response.status === 504;
}

function canRetry(response: HttpResponseOutput, method: HttpMethod) {
  // A 503 or 504 can arrive after Graph has already done the work, so a POST is only sent again
  // on a 429, which Graph answers before acting. Sending twice would deliver an email twice.
  return method === "POST" ? response.status === 429 : isRateLimit(response);
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"] ?? response.headers["Retry-After"]);
  if (!Number.isFinite(seconds) || seconds <= 0) return retryDelayMs;
  return Math.min(seconds * 1000, maxRetryDelayMs);
}

function isMissing(response: HttpResponseOutput) {
  const code = errorOf(response)?.code;
  return response.status === 404 || code === "ErrorItemNotFound" || code === "ErrorFolderNotFound";
}

export function failureOf(
  response: HttpResponseOutput,
  scope: string,
  service: OutlookService = mailService,
) {
  const error = errorOf(response);
  const code = typeof error?.code === "string" ? error.code : "";
  const detail = typeof error?.message === "string" ? error.message : null;
  if (response.status === 401) {
    return `Microsoft did not accept the connection. ${reconnectHint}`;
  }
  const explained = service.explain?.(response);
  if (explained) return explained;
  if (/MailboxNotEnabledForRESTAPI|MailboxNotSupportedForRESTAPI|MailboxNotFound/.test(code)) {
    return "This Microsoft account has no mailbox the Outlook API can use. Outlook.com and Microsoft 365 mailboxes are supported.";
  }
  if (response.status === 403) {
    return `This connection was not given permission to do this. Reconnect the plugin and include the ${scope} scope.`;
  }
  if (isRateLimit(response))
    return "Outlook is rate limiting these requests. Try again in a moment.";
  if (isMissing(response)) return service.notFound;
  if (code === "ErrorInvalidIdMalformed") return service.invalidId;
  return detail
    ? `Outlook rejected the request: ${detail} (status ${response.status}).`
    : `Outlook rejected the request with status ${response.status}.`;
}

export async function callOutlook({
  http,
  installed,
  saveInstalled,
  scope,
  signal,
  service,
  allowMissing,
  request,
}: OutlookCall) {
  const method = request.method ?? "GET";
  let refreshed = false;
  let retried = false;
  for (;;) {
    const token = await accessTokenOf(http, installed, saveInstalled);
    const response = await http.request({
      method,
      url: urlOf(request),
      headers: { ...request.headers, Authorization: `Bearer ${token}` },
      ...(request.json !== undefined ? { json: request.json } : {}),
      failOnErrorStatus: false,
    });
    if (response.status < 400) return response.body;
    if (response.status === 401 && !refreshed) {
      refreshed = true;
      forgetAccessToken(installed);
      continue;
    }
    if (canRetry(response, method) && !retried) {
      retried = true;
      await sleep(retryDelayOf(response), signal);
      continue;
    }
    if (allowMissing && isMissing(response)) return null;
    throw new Error(failureOf(response, scope, service));
  }
}

export async function accountOf(http: PluginHttp, installed: InstallValues | null | undefined) {
  const token = await accessTokenOf(http, installed);
  const response = await http.request({
    url: `${graphBase}?$select=mail,userPrincipalName`,
    headers: { Authorization: `Bearer ${token}` },
    failOnErrorStatus: false,
  });
  const body = isRecord(response.body) ? response.body : {};
  const account = response.status < 400 ? (body.mail ?? body.userPrincipalName) : null;
  if (typeof account !== "string" || !account) {
    throw new Error("Microsoft did not say which account this is. Connect the plugin again.");
  }
  return account;
}

export async function microsoftHttpAuth({ values, http, save }: HttpAuthContext) {
  return { headers: { Authorization: `Bearer ${await accessTokenOf(http, values, save)}` } };
}
