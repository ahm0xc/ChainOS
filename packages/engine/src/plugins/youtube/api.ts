import type { HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttp } from "../contract.ts";
import { callGoogle, failureOf, isRecord } from "../google/api.ts";
import type { GoogleFailure, GoogleRequest, GoogleService } from "../google/api.ts";

export type YouTubeAuth = "account" | "api_key";

export type YouTubeCall = {
  auth: YouTubeAuth;
  http: PluginHttp;
  installed: InstallValues | null | undefined;
  scope: string;
  signal?: AbortSignal;
  request: GoogleRequest;
};

export const youtubeBase = "https://www.googleapis.com/youtube/v3";
export const youtubeUploadBase = "https://www.googleapis.com/upload/youtube/v3";

const reasons: [RegExp, (failure: GoogleFailure) => string][] = [
  [
    /quotaExceeded|dailyLimitExceeded/,
    () =>
      "The Google Cloud project has used its YouTube API quota for today. The quota resets at midnight Pacific Time.",
  ],
  [/youtubeSignupRequired/, () => "This Google account has no YouTube channel."],
  [/commentsDisabled/, () => "Comments are turned off for this video."],
  [
    /invalidImage|mediaBodyRequired/,
    () => "YouTube did not accept the image. Use a JPEG or PNG up to 2 MB.",
  ],
  [
    /forbidden/,
    ({ detail }) =>
      detail
        ? `This Google account is not allowed to do that: ${detail}`
        : "This Google account is not allowed to do that.",
  ],
];

const youtubeService: GoogleService = {
  name: "YouTube",
  apiName: "YouTube Data API v3",
  baseUrl: youtubeBase,
  notFound: "that video, channel, playlist or comment",
  explain: (failure) =>
    reasons.find(([pattern]) => pattern.test(failure.text))?.[1](failure) ?? null,
};

function keyOf(installed: InstallValues | null | undefined) {
  const key = installed?.apiKey?.trim() ?? "";
  if (!key) throw new Error("This plugin has no API key. Open Plugins and add the key again.");
  return key;
}

function keyFailureOf(response: HttpResponseOutput, scope: string) {
  const text =
    isRecord(response.body) && isRecord(response.body.error)
      ? JSON.stringify(response.body.error)
      : "";
  if (/API_KEY_INVALID|keyInvalid|API key not valid/i.test(text)) {
    return "Google did not accept the API key. Check it in the Google Cloud console, then update the plugin.";
  }
  if (/API_KEY_\w+_BLOCKED|ipRefererBlocked/.test(text)) {
    return "The API key is restricted and cannot be used from this server or for the YouTube Data API. Change its restrictions in the Google Cloud console.";
  }
  if (response.status === 401) {
    return "An API key can only read public data. Use a node that runs on a YouTube account for this.";
  }
  return failureOf(youtubeService, response, scope);
}

async function callWithKey({ http, installed, scope, request }: YouTubeCall) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(request.query ?? {})) {
    for (const item of Array.isArray(value) ? value : [value]) params.append(name, item);
  }
  const query = params.toString();
  const response = await http.request({
    method: "GET",
    url: `${youtubeBase}${request.path ?? ""}${query ? `?${query}` : ""}`,
    headers: { "X-Goog-Api-Key": keyOf(installed) },
    failOnErrorStatus: false,
  });
  if (response.status >= 400) {
    throw Object.assign(new Error(keyFailureOf(response, scope)), { status: response.status });
  }
  return response.body;
}

export function callYouTube(call: YouTubeCall) {
  if (call.auth === "api_key") return callWithKey(call);
  return callGoogle({
    service: youtubeService,
    http: call.http,
    installed: call.installed,
    scope: call.scope,
    signal: call.signal,
    request: call.request,
  });
}
