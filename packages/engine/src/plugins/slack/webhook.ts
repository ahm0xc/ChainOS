import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { InstallValues, WebhookRequest } from "../contract.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const eventPresets = [
  "all",
  "messages",
  "app_mentions",
  "reactions",
  "channels",
  "members",
  "files",
  "custom",
] as const;

type EventPreset = (typeof eventPresets)[number];

const presetEvents: Record<Exclude<EventPreset, "all" | "custom">, string[]> = {
  messages: ["message"],
  app_mentions: ["app_mention"],
  reactions: ["reaction_added", "reaction_removed"],
  channels: [
    "channel_created",
    "channel_deleted",
    "channel_rename",
    "channel_archive",
    "channel_unarchive",
  ],
  members: ["member_joined_channel", "member_left_channel", "team_join"],
  files: ["file_shared", "file_created", "file_deleted"],
};

const eventNamePattern = /^[a-z][a-z0-9_.]*$/;
const signatureVersion = "v0";
const toleranceSeconds = 5 * 60;

export function signingSecretOf(installed: InstallValues | null | undefined) {
  const secret = (installed?.signingSecret ?? "").trim();
  if (!secret) {
    throw new Error(
      "This Slack plugin has no Signing Secret. Add the App Signing Secret in Plugins to verify Slack webhook triggers.",
    );
  }
  return secret;
}

async function hmacHexOf(key: string, content: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", imported, encoder.encode(content));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export async function slackSignatureOf(secret: string, timestamp: string, rawBody: string) {
  return `${signatureVersion}=${await hmacHexOf(secret, `${signatureVersion}:${timestamp}:${rawBody}`)}`;
}

function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

export async function rejectionOf(
  request: Pick<WebhookRequest, "headers" | "text">,
  installed: InstallValues | null | undefined,
  now = Date.now(),
) {
  const secret = signingSecretOf(installed);
  const timestamp = request.headers["x-slack-request-timestamp"];
  const received = request.headers["x-slack-signature"];
  if (!timestamp || !received) {
    return "The request is missing Slack signature headers.";
  }
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds) || Math.abs(now / 1000 - seconds) > toleranceSeconds) {
    return "The Slack request timestamp is too old or too far in the future.";
  }
  const expected = await slackSignatureOf(secret, timestamp, request.text);
  return isSame(received, expected)
    ? null
    : "The Slack signature does not match the Signing Secret of this plugin.";
}

export function wantedEventsOf(preset: EventPreset, custom: JsonValue) {
  if (preset === "all") return null;
  if (preset !== "custom") return presetEvents[preset];
  const names = textOf(custom)
    .split(/[\n,]/)
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  if (names.length === 0) throw new Error("Enter at least one Slack event type.");
  const invalid = names.find((name) => !eventNamePattern.test(name));
  if (invalid) {
    throw new Error(
      `${invalid} is not a Slack event type. Use names such as message, app_mention, or reaction_added.`,
    );
  }
  return [...new Set(names)];
}

export function eventChannelIdOf(event: JsonRecord) {
  const direct = stringOf(event.channel) ?? stringOf(event.channel_id);
  if (direct) return direct;
  if (isRecord(event.channel) && stringOf(event.channel.id)) return stringOf(event.channel.id);
  if (isRecord(event.item) && stringOf(event.item.channel)) return stringOf(event.item.channel);
  return null;
}

export function isBotEvent(event: JsonRecord) {
  if (stringOf(event.bot_id) || stringOf(event.subtype) === "bot_message") return true;
  if (isRecord(event.message) && stringOf(event.message.bot_id)) return true;
  if (isRecord(event.previous_message) && stringOf(event.previous_message.bot_id)) return true;
  return false;
}

export function eventUserIdOf(event: JsonRecord) {
  const direct = stringOf(event.user);
  if (direct) return direct;
  if (isRecord(event.user) && stringOf(event.user.id)) return stringOf(event.user.id);
  if (isRecord(event.message) && stringOf(event.message.user)) return stringOf(event.message.user);
  return null;
}

export function withoutToken(body: JsonRecord): JsonRecord {
  const { token: _token, ...rest } = body;
  return rest;
}

export function eventPayloadOf(
  body: JsonRecord,
  event: JsonRecord,
  headers: Record<string, string>,
): JsonValue {
  const retryHeader = headers["x-slack-retry-num"];
  const retryParsed = retryHeader !== undefined ? Number(retryHeader) : NaN;
  const item = isRecord(event.item) ? event.item : null;
  const nestedMessage = isRecord(event.message) ? event.message : null;
  return {
    event: stringOf(event.type),
    subtype: stringOf(event.subtype),
    eventId: stringOf(body.event_id),
    eventTime: typeof body.event_time === "number" ? body.event_time : null,
    teamId: stringOf(body.team_id),
    channelId: eventChannelIdOf(event),
    userId: eventUserIdOf(event),
    text: stringOf(event.text) ?? (nestedMessage ? stringOf(nestedMessage.text) : null),
    ts:
      stringOf(event.ts) ??
      (nestedMessage ? stringOf(nestedMessage.ts) : null) ??
      (item ? stringOf(item.ts) : null),
    threadTs:
      stringOf(event.thread_ts) ?? (nestedMessage ? stringOf(nestedMessage.thread_ts) : null),
    reaction: stringOf(event.reaction),
    itemUserId: stringOf(event.item_user),
    isBot: isBotEvent(event),
    retryNum: Number.isFinite(retryParsed) ? retryParsed : null,
    retryReason: headers["x-slack-retry-reason"] ?? null,
    data: event,
    payload: withoutToken(body),
  };
}
