import { z } from "zod";

import { parseTemplate, textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { sleep } from "../../sleep.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, PluginHttp, PluginHttpRequest } from "../contract.ts";
import { out } from "../output.ts";
import { discordBotSetup, discordWebhookSetup } from "./setup.ts";

type InstallKind = "bot" | "webhook";

type DiscordCall = {
  http: PluginHttp;
  kind: InstallKind;
  request: PluginHttpRequest;
  signal?: AbortSignal;
};

const api = "https://discord.com/api/v10";
const maxContentLength = 2000;
const maxEmbeds = 10;
const maxRateLimitWaitMs = 5000;
const snowflakePattern = /^\d{15,22}$/;
const webhookPattern =
  /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api(?:\/v\d+)?\/webhooks\/\d+\/[\w-]+$/;

const mentionModes = ["users", "roles", "all", "none"] as const;
const maxAllowedRoles = 100;

const allowedMentions: Record<(typeof mentionModes)[number], string[]> = {
  users: ["users"],
  roles: ["users", "roles"],
  all: ["users", "roles", "everyone"],
  none: [],
};

const messageConfig = {
  content: z.json().default(""),
  embeds: z.json().default(""),
  mentions: z.enum(mentionModes).default("users"),
};

const messageFields: FieldSpec[] = [
  {
    kind: "textarea",
    name: "content",
    label: "Message",
    rows: 5,
    placeholder: "New order from {{ trigger.body.customer }}",
    help: "Up to 2000 characters. Discord markdown works.",
  },
  {
    kind: "code",
    language: "json",
    name: "embeds",
    label: "Embeds",
    placeholder: '[{ "title": "Order paid", "description": "Total: $42", "color": 5763719 }]',
    help: "Optional. A JSON list of up to 10 Discord embeds.",
  },
  {
    kind: "select",
    name: "mentions",
    label: "Mentions",
    help: "Which mentions in the message are allowed to notify people.",
    options: [
      { value: "users", label: "Users, and roles typed in the message" },
      { value: "roles", label: "Users and any role" },
      { value: "all", label: "Users, roles, @everyone and @here" },
      { value: "none", label: "Nobody" },
    ],
  },
];

const messageDocs =
  "{ id, channelId, content, timestamp } of the message Discord created. Set content, embeds (a JSON list of Discord embed objects) or both.";

function isRecord(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

function embedsOf(value: JsonValue): JsonValue[] {
  let parsed = value;
  if (typeof value === "string") {
    if (!value.trim()) return [];
    try {
      parsed = JSON.parse(value) as JsonValue;
    } catch {
      throw new Error("Embeds is not valid JSON. Check for a missing quote, comma or bracket.");
    }
  }
  if (parsed === null) return [];
  const embeds = Array.isArray(parsed) ? parsed : [parsed];
  if (!embeds.every((embed) => isRecord(embed))) {
    throw new Error('Embeds must be a JSON list of objects, such as [{ "title": "Hello" }].');
  }
  if (embeds.length > maxEmbeds) {
    throw new Error(
      `A message can have at most ${maxEmbeds} embeds, and this one has ${embeds.length}.`,
    );
  }
  return embeds;
}

// Roles the author typed into the message may be pinged. A role mention that arrives through an
// expression is outside text, so it only notifies when the author allows any role.
function writtenRolesOf(source: JsonValue | undefined) {
  if (typeof source !== "string") return [];
  const roles = parseTemplate(source).flatMap((part) =>
    part.kind === "text"
      ? [...part.value.matchAll(/<@&(\d{15,22})>/g)].map((match) => match[1]!)
      : [],
  );
  return [...new Set(roles)].slice(0, maxAllowedRoles);
}

function messageBodyOf(
  config: { content: JsonValue; embeds: JsonValue; mentions: (typeof mentionModes)[number] },
  writtenContent: JsonValue | undefined,
) {
  const content = textOf(config.content);
  const embeds = embedsOf(config.embeds);
  if (!content.trim() && embeds.length === 0) throw new Error("Enter a message or an embed.");
  if (content.length > maxContentLength) {
    throw new Error(
      `The message is ${content.length} characters long, and Discord allows at most ${maxContentLength}.`,
    );
  }
  const roles = config.mentions === "users" ? writtenRolesOf(writtenContent) : [];
  return {
    content,
    embeds,
    allowed_mentions: {
      parse: allowedMentions[config.mentions],
      ...(roles.length > 0 ? { roles } : {}),
    },
  };
}

function snowflakeOf(value: JsonValue, label: string) {
  if (typeof value === "number") {
    throw new Error(
      `${label} arrived as a number, which cannot hold a Discord ID exactly. Pass it as text instead.`,
    );
  }
  const id = textOf(value).trim();
  if (!id) throw new Error(`Enter a ${label.toLowerCase()}.`);
  if (!snowflakePattern.test(id)) {
    throw new Error(
      `${id} is not a Discord ID. A ${label.toLowerCase()} is a long number such as 1234567890123456789.`,
    );
  }
  return id;
}

function webhookUrlOf(value: string | undefined) {
  const url = (value ?? "").trim().split("?")[0] ?? "";
  if (!webhookPattern.test(url)) {
    throw new Error(
      "The webhook URL is not a Discord webhook. It should look like https://discord.com/api/webhooks/123/abc.",
    );
  }
  return url;
}

function webhookThreadOf(value: string | undefined) {
  const query = (value ?? "").trim().split("?")[1] ?? "";
  const threadId = new URLSearchParams(query).get("thread_id");
  return threadId ? snowflakeOf(threadId, "Thread ID") : null;
}

function botHeaders(token: string | undefined) {
  const value = (token ?? "").trim().replace(/^Bot\s+/i, "");
  if (!value) throw new Error("The plugin has no bot token.");
  return { Authorization: `Bot ${value}` };
}

function retryDelayOf(response: HttpResponseOutput) {
  const seconds = isRecord(response.body) ? response.body.retry_after : null;
  return typeof seconds === "number" && seconds >= 0 ? Math.ceil(seconds * 1000) : null;
}

function failureOf(response: HttpResponseOutput, kind: InstallKind) {
  const detail =
    isRecord(response.body) && typeof response.body.message === "string"
      ? response.body.message
      : null;
  if (response.status === 401) {
    return kind === "bot"
      ? "Discord did not accept the bot token. Update the plugin with a current token."
      : "Discord did not accept the webhook URL. Update the plugin with a current URL.";
  }
  if (response.status === 404 && kind === "webhook") {
    return "This webhook no longer exists in Discord. Create a new one and update the plugin.";
  }
  if (response.status === 429)
    return "Discord is rate limiting these requests. Try again in a moment.";
  return detail
    ? `Discord rejected the request: ${detail} (status ${response.status}).`
    : `Discord rejected the request with status ${response.status}.`;
}

async function callDiscord({ http, kind, request, signal }: DiscordCall): Promise<JsonValue> {
  for (let attempt = 0; ; attempt++) {
    const response = await http.request({ ...request, failOnErrorStatus: false });
    if (response.status < 400) return response.body;
    const delay = retryDelayOf(response);
    const canRetry =
      response.status === 429 && attempt === 0 && delay !== null && delay <= maxRateLimitWaitMs;
    if (!canRetry) throw new Error(failureOf(response, kind));
    await sleep(delay, signal);
  }
}

function messageOf(body: JsonValue): JsonValue {
  const message = isRecord(body) ? body : {};
  return {
    id: message.id ?? null,
    channelId: message.channel_id ?? null,
    content: message.content ?? "",
    timestamp: message.timestamp ?? null,
  };
}

const messageOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the message.", "1234567890123456789")),
    channelId: out.nullable(out.string("The ID of the channel or thread it was posted in.")),
    content: out.string("The text of the message as Discord stored it."),
    timestamp: out.nullable(
      out.string("When it was sent, as an ISO date.", "2026-01-15T09:30:00.000000+00:00"),
    ),
  },
  "The message Discord created.",
);

const messageSample = {
  id: "1329134578021347328",
  channelId: "1192837465019283746",
  content: "New order from Jane Doe: 2 items, total $42.00",
  timestamp: "2026-01-15T09:30:00.418000+00:00",
};

function validateMessage(config: Record<string, JsonValue>) {
  return isBlank(config.content) && isBlank(config.embeds) ? "Enter a message or an embed." : null;
}

export const discordPlugin = definePlugin({
  id: "discord",
  name: "Discord",
  description: "Send messages to Discord channels and members.",
  icon: "DiscordLogo",
  hosts: ["discord.com", "*.discord.com", "discordapp.com", "*.discordapp.com"],
  installs: {
    webhook: {
      label: "Discord webhook",
      description: "Posts messages to one channel.",
      setupGuide: "/plugins/discord/#set-up-a-webhook",
      setup: discordWebhookSetup,
      fields: [
        {
          kind: "secret",
          name: "url",
          label: "Webhook URL",
          placeholder: "https://discord.com/api/webhooks/...",
        },
      ],
      test: async ({ values, http, signal }) => {
        const body = await callDiscord({
          http,
          kind: "webhook",
          request: { url: webhookUrlOf(values.url) },
          signal,
        });
        const name = isRecord(body) && typeof body.name === "string" ? body.name : null;
        return name ? `Connected to the webhook ${name}.` : "The webhook works.";
      },
    },
    bot: {
      httpAuth: ({ values }) => ({ headers: botHeaders(values.token) }),
      label: "Discord bot",
      description: "Posts to any channel the bot can see, and messages members directly.",
      setupGuide: "/plugins/discord/#set-up-a-bot",
      setup: discordBotSetup,
      fields: [{ kind: "secret", name: "token", label: "Bot token" }],
      test: async ({ values, http, signal }) => {
        const body = await callDiscord({
          http,
          kind: "bot",
          request: { url: `${api}/users/@me`, headers: botHeaders(values.token) },
          signal,
        });
        const name = isRecord(body) && typeof body.username === "string" ? body.username : null;
        return name ? `Connected as ${name}.` : "The bot token works.";
      },
    },
  },
  actions: {
    send_webhook_message: {
      label: "Send Webhook Message",
      description: "Post a message to the channel a webhook belongs to.",
      keyPrefix: "discord",
      install: "webhook",
      docs: {
        result: `${messageDocs} username and avatarUrl replace the webhook's name and picture for this message.`,
      },
      output: messageOutput,
      sample: messageSample,
      config: z.object({
        ...messageConfig,
        username: z.json().default(""),
        avatarUrl: z.json().default(""),
      }),
      fields: [
        ...messageFields,
        {
          kind: "text",
          name: "username",
          label: "Display name",
          help: "Optional. Replaces the webhook's name for this message.",
        },
        {
          kind: "text",
          name: "avatarUrl",
          label: "Avatar URL",
          placeholder: "https://example.com/avatar.png",
          help: "Optional. Replaces the webhook's picture for this message.",
        },
      ],
      validate: validateMessage,
      run: async ({ config, installed, http, signal, node }) => {
        const threadId = webhookThreadOf(installed?.url);
        const username = textOf(config.username).trim();
        const avatarUrl = textOf(config.avatarUrl).trim();
        const body = await callDiscord({
          http,
          kind: "webhook",
          request: {
            method: "POST",
            url: webhookUrlOf(installed?.url),
            query: { wait: "true", ...(threadId ? { thread_id: threadId } : {}) },
            json: {
              ...messageBodyOf(config, node.config.content),
              ...(username ? { username } : {}),
              ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
            },
          },
          signal,
        });
        return { output: messageOf(body) };
      },
    },
    send_message: {
      label: "Send Message",
      description: "Post a message to a channel as your bot.",
      keyPrefix: "discord",
      install: "bot",
      docs: {
        result: `${messageDocs} channelId is the numeric ID of a channel or thread the bot can post in, passed as text.`,
      },
      output: messageOutput,
      sample: messageSample,
      config: z.object({ channelId: z.json().default(""), ...messageConfig }),
      fields: [
        {
          kind: "text",
          name: "channelId",
          label: "Channel ID",
          placeholder: "1234567890123456789",
          help: "Turn on Developer Mode in Discord, then right-click a channel and choose Copy Channel ID.",
        },
        ...messageFields,
      ],
      validate: (config) =>
        isBlank(config.channelId) ? "Enter a channel ID." : validateMessage(config),
      run: async ({ config, installed, http, signal, node }) => {
        const headers = botHeaders(installed?.token);
        const channelId = snowflakeOf(config.channelId, "Channel ID");
        const body = await callDiscord({
          http,
          kind: "bot",
          request: {
            method: "POST",
            url: `${api}/channels/${channelId}/messages`,
            headers,
            json: messageBodyOf(config, node.config.content),
          },
          signal,
        });
        return { output: messageOf(body) };
      },
    },
    send_direct_message: {
      label: "Send Direct Message",
      description: "Message a member privately as your bot.",
      keyPrefix: "discord_dm",
      install: "bot",
      docs: {
        result: `${messageDocs} userId is the numeric ID of a member who shares a server with the bot, passed as text.`,
      },
      output: messageOutput,
      sample: messageSample,
      config: z.object({ userId: z.json().default(""), ...messageConfig }),
      fields: [
        {
          kind: "text",
          name: "userId",
          label: "User ID",
          placeholder: "1234567890123456789",
          help: "Turn on Developer Mode in Discord, then right-click a member and choose Copy User ID. The member must share a server with the bot.",
        },
        ...messageFields,
      ],
      validate: (config) => (isBlank(config.userId) ? "Enter a user ID." : validateMessage(config)),
      run: async ({ config, installed, http, signal, node }) => {
        const headers = botHeaders(installed?.token);
        const userId = snowflakeOf(config.userId, "User ID");
        const message = messageBodyOf(config, node.config.content);
        const channel = await callDiscord({
          http,
          kind: "bot",
          request: {
            method: "POST",
            url: `${api}/users/@me/channels`,
            headers,
            json: { recipient_id: userId },
          },
          signal,
        });
        const channelId = isRecord(channel) && typeof channel.id === "string" ? channel.id : null;
        if (!channelId) throw new Error("Discord did not open a direct message with this member.");
        const body = await callDiscord({
          http,
          kind: "bot",
          request: {
            method: "POST",
            url: `${api}/channels/${channelId}/messages`,
            headers,
            json: message,
          },
          signal,
        });
        return { output: messageOf(body) };
      },
    },
  },
});
