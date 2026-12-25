import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import type { InstallValues, PluginHttp, PluginHttpRequest } from "../contract.ts";
import { cacheToken } from "../token-cache.ts";
import type { CachedToken } from "../token-cache.ts";

export type JsonRecord = { [key: string]: JsonValue };

export const slackApiBase = "https://slack.com/api";
export const slackHosts = ["slack.com", "*.slack.com", "slack-files.com", "*.slack-files.com"];
export const maxListResults = 1000;

const maxRateLimitWaitMs = 5000;
const channelCacheMs = 10 * 60 * 1000;
const channelPageSize = 999;
const maxChannelPages = 50;
const channelCache = new Map<string, CachedToken>();
const webhookUrlPattern = /^https:\/\/hooks\.slack\.com\/(?:services|triggers)\/[A-Za-z0-9/_-]+$/;
const responseUrlPattern =
  /^https:\/\/hooks\.slack\.com\/(?:commands|actions|app)\/[A-Za-z0-9/_-]+$/;
const channelIdPattern = /^[CDGUW][A-Z0-9]{8,}$/;
const channelUrlPattern = /slack\.com\/archives\/([CDG][A-Z0-9]{8,})/i;
const userIdPattern = /^[UW][A-Z0-9]{8,}$/;

export function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function numberOf(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function boolOf(value: JsonValue | undefined) {
  return typeof value === "boolean" ? value : null;
}

export function listOf(value: JsonValue | undefined) {
  return Array.isArray(value) ? value : [];
}

export function botTokenOf(installed: InstallValues | null | undefined) {
  const token = (installed?.token ?? "").trim().replace(/^Bearer\s+/i, "");
  if (!token) throw new Error("The Slack plugin has no bot token.");
  return token;
}

export function webhookUrlOf(value: string | undefined) {
  const url = (value ?? "").trim();
  if (!webhookUrlPattern.test(url)) {
    throw new Error(
      "The webhook URL is not a Slack incoming webhook. It should look like https://hooks.slack.com/services/T.../B.../...",
    );
  }
  return url;
}

export function responseUrlOf(value: string) {
  const url = value.trim();
  if (!responseUrlPattern.test(url)) {
    throw new Error(
      "The response URL must be a Slack response_url starting with https://hooks.slack.com/commands/, /actions/, or /app/.",
    );
  }
  return url;
}

const errorMessages: Record<string, (body: JsonRecord) => string> = {
  invalid_auth: () =>
    "Slack did not accept the token. Update the Slack plugin with a current token.",
  token_revoked: () =>
    "This Slack token has been revoked. Update the Slack plugin with a new token.",
  token_expired: () => "This Slack token has expired. Update the Slack plugin with a new token.",
  account_inactive: () => "This Slack account or bot is inactive.",
  not_authed: () => "Slack did not receive an authentication token.",
  missing_scope: (body) => {
    const needed = stringOf(body.needed);
    return needed
      ? `The Slack token is missing the ${needed} scope. Add it in your Slack app OAuth & Permissions and reinstall the app.`
      : "The Slack token does not have the required OAuth scope for this action.";
  },
  not_in_channel: () =>
    "The Slack bot is not in that channel. Invite it or run Join Channel first.",
  already_in_channel: () => "The Slack bot is already a member of that channel.",
  cant_invite_self: () => "The bot cannot invite itself to a channel; use Join Channel instead.",
  channel_not_found: () => "Slack could not find that channel.",
  user_not_found: () => "Slack could not find that user.",
  users_not_found: () => "Slack could not find one or more of those users.",
  message_not_found: () => "Slack could not find that message.",
  thread_not_found: () => "Slack could not find that thread.",
  file_not_found: () => "Slack could not find that file.",
  no_reaction: () => "That reaction is not on the message.",
  already_reacted: () => "That reaction is already on the message.",
  already_pinned: () => "That message is already pinned.",
  no_pin: () => "That message is not pinned.",
  name_taken: () => "A channel with that name already exists in Slack.",
  restricted_action: () => "Workspace settings do not allow this token to perform that action.",
  is_archived: () => "That channel is archived.",
  channel_is_archived: () => "That channel is archived.",
  not_archived: () => "That channel is not archived.",
  time_in_past: () => "The scheduled time is in the past. Choose a future time.",
  invalid_blocks: () => "Slack rejected the Blocks JSON structure. Check the block definitions.",
  ratelimited: () => "Slack is rate limiting these requests. Try again in a moment.",
  cant_delete_message: () => "The bot does not have permission to delete that message.",
  cant_update_message: () => "The bot does not have permission to update that message.",
  not_allowed_token_type: () =>
    "This Slack endpoint requires a user token (xoxp-...) rather than a bot token (xoxb-...).",
  msg_too_long: () => "The message is too long for Slack.",
};

function slackErrorOf(response: HttpResponseOutput): string {
  if (response.status === 429) {
    return "Slack is rate limiting these requests. Try again in a moment.";
  }
  if (response.status === 401 || response.status === 403) {
    return "Slack did not accept the token. Update the Slack plugin with a current token.";
  }
  if (isRecord(response.body)) {
    const code = stringOf(response.body.error);
    if (code) {
      const custom = Object.hasOwn(errorMessages, code)
        ? errorMessages[code]?.(response.body)
        : undefined;
      if (custom) return custom;
      const metadata = isRecord(response.body.response_metadata)
        ? listOf(response.body.response_metadata.messages).filter(
            (item): item is string => typeof item === "string",
          )
        : [];
      const extra = metadata.length > 0 ? ` (${metadata.join("; ")})` : "";
      return `Slack rejected the request (${code})${extra}.`;
    }
  }
  return `Slack rejected the request with status ${response.status}.`;
}

function retryDelayMsOf(response: HttpResponseOutput) {
  const header = response.headers["retry-after"];
  if (!header) return null;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

export async function callSlack(options: {
  http: PluginHttp;
  installed: InstallValues | null;
  methodName: string;
  httpMethod?: "GET" | "POST";
  query?: Record<string, string>;
  json?: JsonValue;
  form?: Record<string, string>;
  signal?: AbortSignal;
}): Promise<JsonRecord> {
  const token = botTokenOf(options.installed);
  const url = `${slackApiBase}/${options.methodName}`;
  const httpMethod = options.httpMethod ?? (options.json || options.form ? "POST" : "GET");

  for (let attempt = 0; ; attempt++) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    const request: PluginHttpRequest = {
      method: httpMethod,
      url,
      headers,
      ...(options.query ? { query: options.query } : {}),
      failOnErrorStatus: false,
    };
    if (options.json !== undefined) {
      request.json = options.json;
      headers["Content-Type"] = "application/json; charset=utf-8";
    } else if (options.form !== undefined) {
      request.body = new URLSearchParams(options.form).toString();
      headers["Content-Type"] = "application/x-www-form-urlencoded";
    }

    const response = await options.http.request(request);
    if (response.status < 400 && isRecord(response.body) && response.body.ok === true) {
      return response.body;
    }

    const delay = retryDelayMsOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (canRetry) {
      await sleep(delay, options.signal);
      continue;
    }
    throw new Error(slackErrorOf(response));
  }
}

export async function postSlackHookUrl(options: {
  http: PluginHttp;
  url: string;
  payload: JsonValue;
  signal?: AbortSignal;
  kind: "webhook" | "response_url";
}) {
  for (let attempt = 0; ; attempt++) {
    const response = await options.http.request({
      method: "POST",
      url: options.url,
      json: options.payload,
      failOnErrorStatus: false,
    });
    if (response.status < 400) {
      if (isRecord(response.body) && response.body.ok === false) {
        throw new Error(slackErrorOf(response));
      }
      return response.body;
    }
    const delay = retryDelayMsOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (canRetry) {
      await sleep(delay, options.signal);
      continue;
    }
    if (response.status === 404 || response.status === 403 || response.status === 410) {
      throw new Error(
        options.kind === "response_url"
          ? "This Slack response URL has expired or is no longer valid (response URLs expire after 30 minutes)."
          : "This webhook URL is no longer valid in Slack. Create a new incoming webhook and update the plugin.",
      );
    }
    const detail = typeof response.body === "string" && response.body ? `: ${response.body}` : "";
    throw new Error(`Slack request failed with status ${response.status}${detail}.`);
  }
}

export function callSlackWebhook(options: {
  http: PluginHttp;
  installed: InstallValues | null;
  payload: JsonValue;
  signal?: AbortSignal;
}) {
  return postSlackHookUrl({
    http: options.http,
    url: webhookUrlOf(options.installed?.url),
    payload: options.payload,
    signal: options.signal,
    kind: "webhook",
  });
}

export async function listSlackPages(options: {
  http: PluginHttp;
  installed: InstallValues | null;
  methodName: string;
  itemsKey: string;
  query?: Record<string, string>;
  limit: number;
  signal?: AbortSignal;
}) {
  const items: JsonValue[] = [];
  let cursor = "";
  let hasMore = false;

  while (items.length < options.limit) {
    const pageLimit = Math.min(200, options.limit - items.length);
    const body = await callSlack({
      http: options.http,
      installed: options.installed,
      methodName: options.methodName,
      query: {
        ...options.query,
        limit: String(pageLimit),
        ...(cursor ? { cursor } : {}),
      },
      signal: options.signal,
    });
    const batch = listOf(body[options.itemsKey]);
    items.push(...batch);
    const meta = isRecord(body.response_metadata) ? body.response_metadata : null;
    const nextCursor = meta ? (stringOf(meta.next_cursor)?.trim() ?? "") : "";
    if (items.length > options.limit) {
      hasMore = true;
      break;
    }
    if (!nextCursor) {
      hasMore = false;
      break;
    }
    if (items.length === options.limit) {
      hasMore = true;
      break;
    }
    cursor = nextCursor;
  }

  return { items: items.slice(0, options.limit), hasMore };
}

async function searchChannelsByName(options: {
  http: PluginHttp;
  installed: InstallValues | null;
  targetName: string;
  types: string;
  excludeArchived: boolean;
  signal?: AbortSignal;
}) {
  let cursor = "";
  for (let page = 0; page < maxChannelPages; page++) {
    const body = await callSlack({
      http: options.http,
      installed: options.installed,
      methodName: "conversations.list",
      query: {
        types: options.types,
        exclude_archived: options.excludeArchived ? "true" : "false",
        limit: String(channelPageSize),
        ...(cursor ? { cursor } : {}),
      },
      signal: options.signal,
    });
    for (const item of listOf(body.channels)) {
      if (!isRecord(item)) continue;
      const name = stringOf(item.name)?.toLowerCase();
      const id = stringOf(item.id);
      if (id && name === options.targetName) return id;
    }
    const meta = isRecord(body.response_metadata) ? body.response_metadata : null;
    const nextCursor = meta ? (stringOf(meta.next_cursor)?.trim() ?? "") : "";
    if (!nextCursor) return null;
    cursor = nextCursor;
  }
  throw new Error(
    `#${options.targetName} is not among the channels that can be searched by name here. Use the channel ID.`,
  );
}

export async function resolveChannelId(options: {
  http: PluginHttp;
  installed: InstallValues | null;
  raw: string;
  excludeArchived?: boolean;
  signal?: AbortSignal;
}) {
  const value = options.raw.trim();
  if (!value) throw new Error("Enter a channel ID or name.");
  const urlMatch = channelUrlPattern.exec(value);
  if (urlMatch?.[1]) return urlMatch[1];
  if (channelIdPattern.test(value)) return value;

  const targetName = value.replace(/^#/, "").toLowerCase();
  const excludeArchived = options.excludeArchived ?? true;
  const key = JSON.stringify([botTokenOf(options.installed), excludeArchived, targetName]);
  const cached = channelCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.token;
  let found: string | null = null;
  try {
    found = await searchChannelsByName({
      http: options.http,
      installed: options.installed,
      targetName,
      types: "public_channel,private_channel",
      excludeArchived,
      signal: options.signal,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (
      !message.includes("groups:read") &&
      !message.includes("missing the") &&
      !message.includes("does not have the required OAuth scope")
    ) {
      throw error;
    }
    found = await searchChannelsByName({
      http: options.http,
      installed: options.installed,
      targetName,
      types: "public_channel",
      excludeArchived,
      signal: options.signal,
    });
  }
  if (found) {
    cacheToken(channelCache, key, { token: found, expiresAt: Date.now() + channelCacheMs });
    return found;
  }
  throw new Error(`Slack could not find a channel named #${targetName}.`);
}

export async function resolveUserIds(options: {
  http: PluginHttp;
  installed: InstallValues | null;
  users: string[];
  max: number;
  signal?: AbortSignal;
}) {
  const { users, max, ...call } = options;
  const wanted = [...new Set(users)];
  if (wanted.length === 0) throw new Error("Enter at least one user ID or email.");
  if (wanted.length > max) throw new Error(`Enter at most ${max} users.`);
  const ids = new Set<string>();
  for (const raw of wanted) ids.add(await resolveUserId({ ...call, raw }));
  return [...ids];
}

export async function resolveUserId(options: {
  http: PluginHttp;
  installed: InstallValues | null;
  raw: string;
  signal?: AbortSignal;
}) {
  const value = options.raw.trim().replace(/^@/, "");
  if (!value) throw new Error("Enter a user ID or email.");
  if (userIdPattern.test(value)) return value;
  if (value.includes("@")) {
    const body = await callSlack({
      http: options.http,
      installed: options.installed,
      methodName: "users.lookupByEmail",
      query: { email: value },
      signal: options.signal,
    });
    const user = isRecord(body.user) ? body.user : null;
    const id = user ? stringOf(user.id) : null;
    if (id) return id;
    throw new Error(`Slack could not find a user with email ${value}.`);
  }
  throw new Error(
    `${value} is not a Slack user ID or email. Pass a user ID (such as U01234567) or an email address.`,
  );
}
