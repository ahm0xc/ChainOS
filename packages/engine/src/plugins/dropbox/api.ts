import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp } from "../contract.ts";
import type { FileValue } from "../files.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { cacheToken } from "../token-cache.ts";
import type { CachedToken } from "../token-cache.ts";

export type DropboxCall = {
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  scope: string;
  signal?: AbortSignal;
};

export type DropboxRequest = {
  path: string;
  args?: JsonValue;
  bodyBytes?: Uint8Array;
  timeoutMs?: number;
};

type Credentials = { clientId: string; clientSecret: string; refreshToken: string };

type Delivery = "json" | "bytes" | { name: string; mimeType: string };

type DropboxResponse = HttpBytesResponse & { file?: FileValue | null };

export const dropboxAuthorizeUrl = "https://www.dropbox.com/oauth2/authorize";
export const dropboxTokenUrl = "https://api.dropboxapi.com/oauth2/token";

const apiBase = "https://api.dropboxapi.com/2";
const contentBase = "https://content.dropboxapi.com/2";
const refreshMarginMs = 60_000;
const retryDelayMs = 1500;
const maxRetryDelayMs = 10_000;
const reconnectHint = "Open Plugins, choose Reconnect on this plugin, and connect it again.";

const tokenCache = new Map<string, CachedToken>();

const reasons: [RegExp, string][] = [
  [
    /malformed_path/,
    "That is not a valid Dropbox path. A path starts with a slash, such as /Reports/2026.pdf.",
  ],
  [/shared_link_not_found/, "Dropbox could not find that shared link."],
  [/shared_link_access_denied/, "This Dropbox account is not allowed to change that shared link."],
  [/not_found/, "Dropbox could not find that file or folder. Check the path."],
  [/not_file/, "That path is a folder, not a file."],
  [/not_folder/, "That path is a file, not a folder."],
  [/insufficient_space|insufficient_quota/, "The Dropbox storage is full."],
  [/conflict/, "Something with that name is already there."],
  [/disallowed_name/, "Dropbox does not allow that file or folder name."],
  [/restricted_content/, "Dropbox does not allow this file to be used because of its content."],
  [/unsupported_file|non_exportable/, "Dropbox cannot download or export this kind of file."],
  [
    /email_not_verified/,
    "Verify the email address of the Dropbox account before sharing with a link.",
  ],
  [/settings_error/, "The Dropbox plan of this account does not allow those link settings."],
  [/cant_(copy|move)_shared_folder/, "Dropbox does not allow a shared folder to be moved there."],
  [/cant_move_folder_into_itself/, "A folder cannot be moved into itself."],
  [/too_many_files/, "That is too many files for Dropbox to handle in one request."],
  [/duplicated_or_nested_paths/, "The destination is inside the file or folder being moved."],
  [
    /no_write_permission|no_permission|access_denied|team_folder|read_only/,
    "This Dropbox account is not allowed to do that here.",
  ],
  [/download_failed/, "Dropbox could not download that URL."],
  [/invalid_url/, "Dropbox did not accept that URL."],
];

function credentialsOf(installed: InstallValues | null | undefined): Credentials {
  const clientId = installed?.clientId?.trim() ?? "";
  const clientSecret = installed?.clientSecret?.trim() ?? "";
  const refreshToken = installed?.refreshToken?.trim() ?? "";
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error(`This plugin is not connected to Dropbox. ${reconnectHint}`);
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
    return `Dropbox no longer accepts this connection. Access may have been removed in the Dropbox account settings. ${reconnectHint}`;
  }
  if (code === "invalid_client") {
    return `Dropbox did not accept the app key and app secret. ${reconnectHint}`;
  }
  return `Dropbox did not give the plugin an access token (status ${response.status}). ${reconnectHint}`;
}

export async function accessTokenOf(http: PluginHttp, installed: InstallValues | null | undefined) {
  const credentials = credentialsOf(installed);
  const key = cacheKeyOf(credentials);
  const cached = tokenCache.get(key);
  if (cached && cached.expiresAt - Date.now() > refreshMarginMs) return cached.token;
  const response = await http.request({
    method: "POST",
    url: dropboxTokenUrl,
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
  const seconds = typeof body.expires_in === "number" ? body.expires_in : 14_400;
  cacheToken(tokenCache, key, { token: body.access_token, expiresAt: Date.now() + seconds * 1000 });
  return body.access_token;
}

function forgetAccessToken(installed: InstallValues | null | undefined) {
  tokenCache.delete(cacheKeyOf(credentialsOf(installed)));
}

// Dropbox reads this header as ASCII, so every other character has to be written as an escape.
export function headerJsonOf(args: JsonValue) {
  return JSON.stringify(args).replace(
    /[\u007f-\uffff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

export function errorSummaryOf(response: HttpResponseOutput) {
  const body = response.body;
  if (isRecord(body) && typeof body.error_summary === "string") {
    return body.error_summary.replace(/[/.]+$/, "");
  }
  return typeof body === "string" ? body.trim() : "";
}

function errorOf(response: HttpResponseOutput) {
  const error = isRecord(response.body) ? response.body.error : null;
  return isRecord(error) ? error : {};
}

function errorTagOf(response: HttpResponseOutput) {
  const tag = errorOf(response)[".tag"];
  return typeof tag === "string" ? tag : "";
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = Number(response.headers["retry-after"]);
  if (!Number.isFinite(seconds) || seconds <= 0) return retryDelayMs;
  return Math.min(seconds * 1000, maxRetryDelayMs);
}

export function failureOf(response: HttpResponseOutput, scope: string) {
  const summary = errorSummaryOf(response);
  if (response.status === 401 && errorTagOf(response) === "missing_scope") {
    const required = errorOf(response).required_scope;
    return `This connection was not given permission to do this. Turn on ${typeof required === "string" ? required : scope} on the Permissions tab of your Dropbox app, then choose Reconnect on this plugin.`;
  }
  if (response.status === 401) return `Dropbox did not accept the connection. ${reconnectHint}`;
  if (response.status === 429) return "Dropbox is rate limiting these requests. Try again shortly.";
  const explained = reasons.find(([pattern]) => pattern.test(summary))?.[1];
  if (explained) return explained;
  return summary
    ? `Dropbox rejected the request: ${summary} (status ${response.status}).`
    : `Dropbox rejected the request with status ${response.status}.`;
}

async function send(
  { http, installed, signal }: DropboxCall,
  request: DropboxRequest,
  delivery: Delivery,
): Promise<DropboxResponse> {
  const isContent = delivery !== "json" || request.bodyBytes !== undefined;
  let refreshed = false;
  let retried = false;
  for (;;) {
    const token = await accessTokenOf(http, installed);
    const input = {
      method: "POST" as const,
      url: `${isContent ? contentBase : apiBase}${request.path}`,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(isContent
          ? {
              "Dropbox-API-Arg": headerJsonOf(request.args ?? null),
              ...(request.bodyBytes ? { "Content-Type": "application/octet-stream" } : {}),
            }
          : { "Content-Type": "application/json" }),
      },
      ...(isContent
        ? request.bodyBytes
          ? { bodyBytes: request.bodyBytes }
          : {}
        : { body: JSON.stringify(request.args ?? null) }),
      ...(request.timeoutMs ? { timeoutMs: request.timeoutMs } : {}),
      failOnErrorStatus: false,
    };
    const response: DropboxResponse =
      delivery === "bytes"
        ? await http.download(input)
        : delivery === "json"
          ? { ...(await http.request(input)), bytes: null }
          : { ...(await http.downloadFile(input, delivery)), bytes: null };
    if (response.status < 400) return response;
    const tag = errorTagOf(response);
    if (response.status === 401 && tag !== "missing_scope" && !refreshed) {
      refreshed = true;
      forgetAccessToken(installed);
      continue;
    }
    if (response.status === 429 && !retried) {
      retried = true;
      await sleep(retryDelayOf(response), signal);
      continue;
    }
    return response;
  }
}

export async function requestDropbox(
  call: DropboxCall,
  request: DropboxRequest,
): Promise<HttpResponseOutput> {
  const { status, headers, body } = await send(call, request, "json");
  return { status, headers, body };
}

export async function callDropbox(call: DropboxCall, request: DropboxRequest): Promise<JsonValue> {
  const response = await requestDropbox(call, request);
  if (response.status >= 400) throw new Error(failureOf(response, call.scope));
  return response.body;
}

export function resultOf(headers: Record<string, string>): JsonRecord {
  try {
    const parsed = JSON.parse(headers["dropbox-api-result"] ?? "") as JsonValue;
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export async function downloadDropbox(call: DropboxCall, request: DropboxRequest) {
  const response = await send(call, request, "bytes");
  if (response.status >= 400) throw new Error(failureOf(response, call.scope));
  return { bytes: response.bytes ?? new Uint8Array(), result: resultOf(response.headers) };
}

export async function downloadDropboxFile(
  call: DropboxCall,
  request: DropboxRequest,
  described: { name: string; mimeType: string },
) {
  const response = await send(call, request, described);
  if (response.status >= 400) throw new Error(failureOf(response, call.scope));
  if (!response.file) throw new Error("Dropbox did not send the file.");
  return { file: response.file, result: resultOf(response.headers) };
}

export async function accountOf(http: PluginHttp, installed: InstallValues | null | undefined) {
  const body = await callDropbox(
    { http, installed, scope: "account_info.read" },
    { path: "/users/get_current_account" },
  );
  const email = isRecord(body) && typeof body.email === "string" ? body.email : null;
  if (!email) {
    throw new Error("Dropbox did not say which account this is. Connect the plugin again.");
  }
  return email;
}
