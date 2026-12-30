import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { bytesOfText, isFileValue } from "../files.ts";
import {
  botTokenOf,
  callSlack,
  callSlackWebhook,
  isRecord,
  listOf,
  listSlackPages,
  maxListResults,
  numberOf,
  postSlackHookUrl,
  resolveChannelId,
  resolveUserId,
  resolveUserIds,
  responseUrlOf,
  slackHosts,
  stringOf,
  webhookUrlOf,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  channelFromLinkOrInput,
  channelTypeChoices,
  emojiNameOf,
  isBlank,
  jsonListOf,
  jsonObjectOf,
  listInputOf,
  messageTsOf,
  newChannelNameOf,
  optionalText,
  optionalThreadTsOf,
  optionalUnixSecondsOf,
  requiredText,
  searchSortModes,
  slackHistoryTsOf,
  slackIdOf,
  sortDirections,
  statusEmojiOf,
  threadTsOf,
  unixSecondsOf,
  utcMillisOf,
  wholeNumberOf,
  yesNoOptions,
} from "./input.ts";
import {
  bookmarkOutput,
  bookmarksOutput,
  channelMemberChangeOutput,
  channelMembersOutput,
  channelOutput,
  channelsOutput,
  deleteBookmarkOutput,
  deleteFileOutput,
  deleteMessageOutput,
  deleteReminderOutput,
  deleteScheduledOutput,
  downloadedFileOutput,
  emojiListOutput,
  ephemeralOutput,
  fileInfoOutput,
  filesListOutput,
  interactionOutput,
  leaveChannelOutput,
  messagesListOutput,
  permalinkOutput,
  pinAckOutput,
  pinsOutput,
  postMessageOutput,
  presenceOutput,
  reactionAckOutput,
  reactionsOutput,
  reminderOutput,
  remindersOutput,
  responseUrlAckOutput,
  scheduledMessageOutput,
  scheduledMessagesOutput,
  searchFilesOutput,
  searchMessagesOutput,
  slackEventOutput,
  slashCommandOutput,
  statusOutput,
  teamOutput,
  userOutput,
  usergroupOutput,
  usergroupsOutput,
  usersOutput,
  viewOutput,
  webhookMessageOutput,
} from "./outputs.ts";
import { slackSetup, slackWebhookSetup } from "./setup.ts";
import {
  bookmarkOf,
  channelOf,
  fileOf,
  messageOf,
  pinOf,
  reminderOf,
  scheduledMessageOf,
  userOf,
  usergroupOf,
} from "./shape.ts";
import {
  eventChannelIdOf,
  eventPayloadOf,
  eventPresets,
  isBotEvent,
  rejectionOf,
  signingSecretOf,
  wantedEventsOf,
  withoutToken,
} from "./webhook.ts";

const maxDirectMessageUsers = 8;
const maxInvitedUsers = 100;
const maxGroupUsers = 500;

const defaultLimit = 100;
const channelIdFilterPattern = /^[CDG][A-Z0-9]{8,}$/;
const allowedMessageSubtypes = new Set(["file_share", "thread_broadcast", "me_message"]);

const channelField: FieldSpec = {
  kind: "text",
  name: "channel",
  label: "Channel",
  placeholder: "C0123456789 or #general",
  help: "A channel ID (C...), a channel link, a user ID (U...), or a channel name like #general.",
};

const tsField: FieldSpec = {
  kind: "text",
  name: "ts",
  label: "Message timestamp or link",
  placeholder: "1700000000.123456",
  help: "The ts value of the message, or a Slack message link.",
};

const userField: FieldSpec = {
  kind: "text",
  name: "user",
  label: "User",
  placeholder: "U0123456789 or ada@example.com",
  help: "A Slack user ID (U...) or email address.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const messageFields: FieldSpec[] = [
  {
    kind: "textarea",
    name: "text",
    label: "Message",
    rows: 4,
    placeholder: "Deploy finished for {{ trigger.body.service }}",
    help: "Slack mrkdwn works. Used as fallback text when Blocks are set.",
  },
  {
    kind: "code",
    language: "json",
    name: "blocks",
    label: "Blocks (optional)",
    placeholder: '[{ "type": "section", "text": { "type": "mrkdwn", "text": "*Hello*" } }]',
    help: "Optional. A JSON list of Slack Block Kit blocks.",
  },
  {
    kind: "code",
    language: "json",
    name: "attachments",
    label: "Attachments (optional)",
    placeholder: '[{ "color": "#36a64f", "text": "Details" }]',
    help: "Optional. A JSON list of legacy Slack attachment objects.",
  },
  {
    kind: "text",
    name: "threadTs",
    label: "Thread timestamp (optional)",
    placeholder: "1700000000.123456",
    help: "Reply inside an existing thread by passing its parent ts or message link.",
  },
];

const identityFields: FieldSpec[] = [
  {
    kind: "text",
    name: "username",
    label: "Display name (optional)",
    placeholder: "Deploy Bot",
    help: "Optional. Requires chat:write.customize for bot messages.",
  },
  {
    kind: "text",
    name: "iconEmoji",
    label: "Icon emoji (optional)",
    placeholder: ":rocket:",
    help: "Optional. Emoji like :rocket: (used if Icon URL is empty).",
  },
  {
    kind: "text",
    name: "iconUrl",
    label: "Icon URL (optional)",
    placeholder: "https://example.com/icon.png",
  },
  {
    kind: "select",
    name: "unfurlLinks",
    label: "Link previews",
    options: [
      { value: "default", label: "Slack default" },
      { value: "yes", label: "Expand link previews" },
      { value: "no", label: "Hide link previews" },
    ],
  },
  {
    kind: "select",
    name: "unfurlMedia",
    label: "Media previews",
    options: [
      { value: "default", label: "Slack default" },
      { value: "yes", label: "Expand media previews" },
      { value: "no", label: "Hide media previews" },
    ],
  },
];

const messageConfigFields = {
  text: z.json().default(""),
  blocks: z.json().default(""),
  attachments: z.json().default(""),
  threadTs: z.json().default(""),
};

const identityConfigFields = {
  username: z.json().default(""),
  iconEmoji: z.json().default(""),
  iconUrl: z.json().default(""),
  unfurlLinks: z.enum(["default", "yes", "no"]).default("default"),
  unfurlMedia: z.enum(["default", "yes", "no"]).default("default"),
};

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function validateChannel(config: Record<string, JsonValue>) {
  return isBlank(config.channel) ? "Enter a channel ID or name." : null;
}

function validateChannelAndTs(config: Record<string, JsonValue>) {
  if (isBlank(config.ts)) return "Enter a message timestamp or link.";
  if (isBlank(config.channel) && !channelFromLinkOrInput(config.ts ?? "")) {
    return "Enter a channel ID or name, or pass a Slack message link.";
  }
  return null;
}

function validateMessageContent(config: Record<string, JsonValue>) {
  return isBlank(config.text) && isBlank(config.blocks) && isBlank(config.attachments)
    ? "Enter a message, blocks, or attachments."
    : null;
}

function messagePayloadOf(config: {
  text: JsonValue;
  blocks: JsonValue;
  attachments: JsonValue;
  threadTs: JsonValue;
  username?: JsonValue;
  iconEmoji?: JsonValue;
  iconUrl?: JsonValue;
  unfurlLinks?: "default" | "yes" | "no";
  unfurlMedia?: "default" | "yes" | "no";
}): JsonRecord {
  const text = textOf(config.text);
  const blocks = jsonListOf(config.blocks, "Blocks");
  const attachments = jsonListOf(config.attachments, "Attachments");
  if (!text.trim() && !blocks?.length && !attachments?.length) {
    throw new Error("Enter a message, blocks, or attachments.");
  }
  const threadTs = optionalThreadTsOf(config.threadTs);
  const username = config.username !== undefined ? optionalText(config.username) : undefined;
  const iconUrl = config.iconUrl !== undefined ? optionalText(config.iconUrl) : undefined;
  const iconEmoji = config.iconEmoji !== undefined ? optionalText(config.iconEmoji) : undefined;

  return {
    text,
    ...(blocks ? { blocks } : {}),
    ...(attachments ? { attachments } : {}),
    ...(threadTs ? { thread_ts: threadTs } : {}),
    ...(username ? { username } : {}),
    ...(iconUrl ? { icon_url: iconUrl } : iconEmoji ? { icon_emoji: iconEmoji } : {}),
    ...(config.unfurlLinks && config.unfurlLinks !== "default"
      ? { unfurl_links: config.unfurlLinks === "yes" }
      : {}),
    ...(config.unfurlMedia && config.unfurlMedia !== "default"
      ? { unfurl_media: config.unfurlMedia === "yes" }
      : {}),
  };
}

function conversationTypesOf(choice: (typeof channelTypeChoices)[number]) {
  if (choice === "public") return "public_channel";
  if (choice === "private") return "private_channel";
  if (choice === "dm") return "im,mpim";
  return "public_channel,private_channel";
}

async function resolveChannelForAction(
  http: PluginHttp,
  installed: InstallValues | null,
  rawChannel: JsonValue,
  rawLinkOrTs?: JsonValue,
  signal?: AbortSignal,
) {
  const fromConfig = textOf(rawChannel).trim();
  const raw = fromConfig || (rawLinkOrTs !== undefined ? channelFromLinkOrInput(rawLinkOrTs) : "");
  return resolveChannelId({ http, installed, raw, signal });
}

export const slackPlugin = definePlugin({
  id: "slack",
  name: "Slack",
  description:
    "Send and manage messages, react, pin, handle channels, users, files, modals, reminders, and react to Slack events.",
  icon: "SlackLogo",
  hosts: slackHosts,
  installs: {
    bot: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${botTokenOf(values)}` } }),
      label: "Slack app",
      setupGuide: "/plugins/slack/#install",
      setup: slackSetup,
      description:
        "Full Slack access using a Bot User OAuth Token (xoxb-...). In api.slack.com/apps, create an app, add the Bot Token Scopes your workflows need under OAuth & Permissions, and install it to your workspace. Add your App Signing Secret under Basic Information if you use Slack triggers.",
      fields: [
        {
          kind: "secret",
          name: "token",
          label: "Bot or user OAuth token",
          placeholder: "xoxb-...",
        },
        {
          kind: "secret",
          name: "signingSecret",
          label: "Signing secret",
          placeholder: "Required only for Slack Event, Slash Command, and Interactive triggers",
          optional: true,
        },
      ],
      test: async ({ values, http, signal }) => {
        const body = await callSlack({
          http,
          installed: values,
          methodName: "auth.test",
          signal,
        });
        const team = stringOf(body.team);
        const user = stringOf(body.user);
        const secretNote = values.signingSecret?.trim() ? " Signing secret is saved." : "";
        if (team && user) return `Connected to ${team} as ${user}.${secretNote}`;
        return `Connected to Slack.${secretNote}`;
      },
    },
    webhook: {
      label: "Slack incoming webhook",
      setupGuide: "/plugins/slack/#install",
      setup: slackWebhookSetup,
      description:
        "Posts messages to one channel. In your Slack app settings, turn on Incoming Webhooks, add a webhook to a channel, and copy the webhook URL.",
      fields: [
        {
          kind: "secret",
          name: "url",
          label: "Webhook URL",
          placeholder: "https://hooks.slack.com/services/...",
        },
      ],
      test: async ({ values }) => {
        webhookUrlOf(values.url);
        return "The Slack incoming webhook URL has the right format.";
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Slack Event",
      description:
        "Start the workflow when messages, mentions, reactions, channel updates, or file events happen in Slack.",
      keyPrefix: "slack_event",
      install: "bot",
      docs: {
        result:
          "{ event, subtype, eventId, eventTime, teamId, channelId, userId, text, ts, threadTs, reaction, itemUserId, isBot, retryNum, retryReason, data, payload }. Publish and turn on the workflow before pointing your Slack app's Event Subscriptions Request URL to this webhook URL.",
      },
      output: slackEventOutput,
      config: z.object({
        events: z.enum(eventPresets).default("all"),
        customEvents: z.json().default(""),
        messageSubtypes: z.enum(["plain", "all"]).default("plain"),
        channel: z.json().default(""),
        ignoreBots: z.enum(["yes", "no"]).default("yes"),
        skipRetries: z.enum(["no", "timeouts", "yes"]).default("no"),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          options: [
            { value: "all", label: "All subscribed events" },
            { value: "messages", label: "Messages" },
            { value: "app_mentions", label: "App mentions" },
            { value: "reactions", label: "Reactions added or removed" },
            { value: "channels", label: "Channel changes" },
            { value: "members", label: "Members joining or leaving" },
            { value: "files", label: "File events" },
            { value: "custom", label: "Specific event types" },
          ],
        },
        {
          kind: "select",
          name: "messageSubtypes",
          label: "Message subtypes",
          options: [
            { value: "plain", label: "User messages, file shares, and thread broadcasts" },
            { value: "all", label: "Include edits, deletes, and channel notices" },
          ],
          showWhen: { field: "events", equals: ["messages", "all", "custom"] },
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event types",
          rows: 3,
          placeholder: "message\napp_mention\nreaction_added",
          help: "One Slack event name per line.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          kind: "text",
          name: "channel",
          label: "Channel ID filter (optional)",
          placeholder: "C0123456789",
          help: "Optional. Must be a Slack channel ID such as C0123456789.",
        },
        {
          kind: "select",
          name: "ignoreBots",
          label: "Ignore bot messages",
          options: [
            { value: "yes", label: "Yes (prevents reply loops)" },
            { value: "no", label: "No" },
          ],
        },
        {
          kind: "select",
          name: "skipRetries",
          label: "Slack retries",
          options: [
            { value: "no", label: "Deliver retries of events that did not start a run" },
            { value: "timeouts", label: "Skip http_timeout retries (avoid duplicates)" },
            { value: "yes", label: "Skip all retries" },
          ],
          help: "Controls deliveries carrying an x-slack-retry-num header. An event that already started a run does not start a second one.",
        },
      ],
      validate: (config) => {
        if (!isBlank(config.channel)) {
          const ch = textOf(config.channel ?? "").trim();
          if (!channelIdFilterPattern.test(ch)) {
            return "Channel ID filter must be a Slack channel ID such as C0123456789.";
          }
        }
        if (config.events !== "custom") return null;
        try {
          wantedEventsOf("custom", config.customEvents ?? "");
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      },
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        signingSecretOf(installed);
        const rejection = await rejectionOf(request, installed);
        if (rejection) return answerOf(401, { error: rejection });

        if (!isRecord(request.body)) {
          throw new Error("The request body is not a Slack Events API JSON payload.");
        }
        if (request.body.type === "url_verification") {
          const challenge = stringOf(request.body.challenge);
          if (!challenge) throw new Error("Missing url_verification challenge.");
          return answerOf(200, { challenge });
        }
        if (request.body.type !== "event_callback" || !isRecord(request.body.event)) {
          return answerOf(200, { ok: true, ignored: true });
        }

        const hasRetry = request.headers["x-slack-retry-num"] !== undefined;
        if (hasRetry && config.skipRetries === "yes") {
          return answerOf(200, { ok: true, skippedRetry: true });
        }
        if (hasRetry && config.skipRetries === "timeouts") {
          const reason = request.headers["x-slack-retry-reason"] ?? "";
          if (reason === "http_timeout") {
            return answerOf(200, { ok: true, skippedRetry: true });
          }
        }

        const event = request.body.event;
        const eventType = stringOf(event.type);
        const wanted = wantedEventsOf(config.events, config.customEvents);
        if (wanted && (!eventType || !wanted.includes(eventType))) {
          return answerOf(200, { ok: true, skipped: true });
        }
        const subtype = stringOf(event.subtype);
        if (
          config.messageSubtypes === "plain" &&
          eventType === "message" &&
          subtype !== null &&
          !allowedMessageSubtypes.has(subtype)
        ) {
          return answerOf(200, { ok: true, skippedSubtype: true });
        }

        if (config.ignoreBots === "yes" && isBotEvent(event)) {
          return answerOf(200, { ok: true, skippedBot: true });
        }

        const filterChannel = textOf(config.channel).trim();
        if (filterChannel) {
          const eventChannel = eventChannelIdOf(event);
          if (eventChannel !== filterChannel) {
            return answerOf(200, { ok: true, skippedChannel: true });
          }
        }

        return {
          payload: eventPayloadOf(request.body, event, request.headers),
          response: { status: 200, headers: {}, body: { ok: true } },
          dedupeKey: stringOf(request.body.event_id) ?? undefined,
        };
      },
    },
    slash_command: {
      kind: "webhook",
      label: "Slash Command",
      description: "Start the workflow when a user runs a Slack slash command.",
      keyPrefix: "slack_command",
      install: "bot",
      docs: {
        result:
          "{ command, text, userId, userName, channelId, channelName, teamId, teamDomain, enterpriseId, triggerId, responseUrl, payload }. Replies 200 OK immediately; use Respond to Response URL or Send Message for follow-up replies.",
      },
      output: slashCommandOutput,
      config: z.object({
        command: z.json().default(""),
        ackText: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "command",
          label: "Command filter (optional)",
          placeholder: "/deploy",
          help: "Optional. Only run when the command matches, such as /deploy.",
        },
        {
          kind: "text",
          name: "ackText",
          label: "Immediate reply text (optional)",
          placeholder: "Got it, working on that...",
          help: "Optional ephemeral message shown right away. Leave empty for a silent acknowledgment, then reply with Respond to Response URL.",
        },
      ],
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        signingSecretOf(installed);
        const rejection = await rejectionOf(request, installed);
        if (rejection) return answerOf(401, { error: rejection });

        const body = isRecord(request.body) ? request.body : {};
        const command = stringOf(body.command);
        const rawWanted = textOf(config.command).trim().toLowerCase();
        const wanted = rawWanted ? (rawWanted.startsWith("/") ? rawWanted : `/${rawWanted}`) : "";
        if (wanted && (command?.toLowerCase() ?? "") !== wanted) {
          return answerOf(200, {
            response_type: "ephemeral",
            text: `This endpoint only handles ${wanted}.`,
          });
        }
        const ack = textOf(config.ackText).trim();
        return {
          payload: {
            command,
            text: stringOf(body.text) ?? "",
            userId: stringOf(body.user_id),
            userName: stringOf(body.user_name),
            channelId: stringOf(body.channel_id),
            channelName: stringOf(body.channel_name),
            teamId: stringOf(body.team_id),
            teamDomain: stringOf(body.team_domain),
            enterpriseId: stringOf(body.enterprise_id),
            triggerId: stringOf(body.trigger_id),
            responseUrl: stringOf(body.response_url),
            payload: withoutToken(body),
          },
          response: {
            status: 200,
            headers: {},
            body: ack ? { response_type: "ephemeral", text: ack } : "",
          },
        };
      },
    },
    interaction: {
      kind: "webhook",
      label: "Interactive Payload",
      description:
        "Start the workflow when a user clicks a button, uses a select menu, submits a modal, or triggers a shortcut.",
      keyPrefix: "slack_interaction",
      install: "bot",
      docs: {
        result:
          "{ type, actionId, blockId, value, values, callbackId, viewId, triggerId, responseUrl, userId, userName, channelId, teamId, actions, view, payload }. Point your Slack app's Interactivity Request URL to this webhook URL.",
      },
      output: interactionOutput,
      config: z.object({
        interactionType: z
          .enum(["all", "block_actions", "view_submission", "shortcut"])
          .default("all"),
        filterId: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "interactionType",
          label: "Interaction type",
          options: [
            { value: "all", label: "All interactions" },
            { value: "block_actions", label: "Button clicks and menu selections" },
            { value: "view_submission", label: "Modal submissions" },
            { value: "shortcut", label: "Global and message shortcuts" },
          ],
        },
        {
          kind: "text",
          name: "filterId",
          label: "Action or callback ID filter (optional)",
          placeholder: "approve_request",
          help: "Optional. Only start when an action_id or callback_id matches this ID.",
        },
      ],
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        signingSecretOf(installed);
        const rejection = await rejectionOf(request, installed);
        if (rejection) return answerOf(401, { error: rejection });

        const rawPayload =
          isRecord(request.body) && typeof request.body.payload === "string"
            ? request.body.payload
            : null;
        let payload: JsonRecord;
        if (rawPayload) {
          try {
            const parsed = JSON.parse(rawPayload) as JsonValue;
            if (!isRecord(parsed)) throw new Error("not an object");
            payload = parsed;
          } catch {
            throw new Error("The Slack interaction payload is not valid JSON.");
          }
        } else if (isRecord(request.body) && stringOf(request.body.type)) {
          payload = request.body;
        } else {
          throw new Error("The request is missing the Slack interaction payload.");
        }

        const type = stringOf(payload.type);
        if (type === "block_suggestion") {
          return answerOf(200, { options: [] });
        }
        if (config.interactionType !== "all") {
          const matchesShortcut =
            config.interactionType === "shortcut" &&
            (type === "shortcut" || type === "message_action");
          if (!matchesShortcut && type !== config.interactionType) {
            return answerOf(200, "");
          }
        }

        const actions = listOf(payload.actions).filter(isRecord);
        const firstAction = actions[0] ?? null;
        const view = isRecord(payload.view) ? payload.view : null;
        const viewState = view && isRecord(view.state) ? view.state : null;
        const values = viewState && isRecord(viewState.values) ? viewState.values : {};
        const callbackId =
          stringOf(payload.callback_id) ?? (view ? stringOf(view.callback_id) : null);

        const filterId = textOf(config.filterId).trim();
        if (filterId) {
          const actionMatches = actions.some((action) => stringOf(action.action_id) === filterId);
          if (!actionMatches && callbackId !== filterId) {
            return answerOf(200, "");
          }
        }

        const user = isRecord(payload.user) ? payload.user : null;
        const channel = isRecord(payload.channel) ? payload.channel : null;
        const team = isRecord(payload.team) ? payload.team : null;
        const selectedOption =
          firstAction && isRecord(firstAction.selected_option) ? firstAction.selected_option : null;
        const selectedOptions = firstAction
          ? listOf(firstAction.selected_options)
              .filter(isRecord)
              .map((opt) => stringOf(opt.value))
              .filter((v): v is string => v !== null)
          : [];
        const value: JsonValue =
          firstAction?.value ??
          selectedOption?.value ??
          (selectedOptions.length > 0 ? selectedOptions : null) ??
          firstAction?.selected_user ??
          firstAction?.selected_users ??
          firstAction?.selected_channel ??
          firstAction?.selected_channels ??
          firstAction?.selected_conversation ??
          firstAction?.selected_conversations ??
          firstAction?.selected_date ??
          firstAction?.selected_time ??
          firstAction?.selected_date_time ??
          null;
        const responseUrls = listOf(payload.response_urls).filter(isRecord);
        const responseUrl =
          stringOf(payload.response_url) ??
          (responseUrls[0] ? stringOf(responseUrls[0].response_url) : null);

        return {
          payload: {
            type,
            actionId: firstAction ? stringOf(firstAction.action_id) : null,
            blockId: firstAction ? stringOf(firstAction.block_id) : null,
            value,
            values,
            callbackId,
            viewId: view ? stringOf(view.id) : null,
            triggerId: stringOf(payload.trigger_id),
            responseUrl,
            userId: user ? stringOf(user.id) : null,
            userName: user ? (stringOf(user.username) ?? stringOf(user.name)) : null,
            channelId: channel ? stringOf(channel.id) : null,
            teamId: team ? stringOf(team.id) : null,
            actions,
            view,
            payload: withoutToken(payload),
          },
          response: { status: 200, headers: {}, body: "" },
        };
      },
    },
  },
  actions: {
    send_webhook_message: {
      label: "Send Webhook Message",
      description: "Post a message to the channel of a Slack incoming webhook.",
      keyPrefix: "slack_webhook",
      install: "webhook",
      docs: { result: "{ ok, text }." },
      output: webhookMessageOutput,
      config: z.object({
        ...messageConfigFields,
        ...identityConfigFields,
      }),
      fields: [...messageFields, ...identityFields],
      validate: validateMessageContent,
      run: async ({ config, http, installed, signal }) => {
        const payload = messagePayloadOf(config);
        await callSlackWebhook({ http, installed, payload, signal });
        return { output: { ok: true, text: textOf(config.text) } };
      },
    },
    respond_to_command: {
      label: "Respond to Response URL",
      description:
        "Send a public or ephemeral message to a Slack slash command or interaction response_url.",
      keyPrefix: "slack_reply",
      install: "bot",
      docs: { result: "{ ok, responseUrl }." },
      output: responseUrlAckOutput,
      config: z.object({
        responseUrl: z.json().default(""),
        responseType: z.enum(["ephemeral", "in_channel"]).default("ephemeral"),
        replaceOriginal: z.enum(["no", "yes"]).default("no"),
        deleteOriginal: z.enum(["no", "yes"]).default("no"),
        ...messageConfigFields,
      }),
      fields: [
        {
          kind: "text",
          name: "responseUrl",
          label: "Response URL",
          placeholder: "{{ trigger.responseUrl }}",
        },
        {
          kind: "select",
          name: "responseType",
          label: "Visibility",
          options: [
            { value: "ephemeral", label: "Only visible to the user (ephemeral)" },
            { value: "in_channel", label: "Visible to the channel" },
          ],
        },
        {
          kind: "select",
          name: "replaceOriginal",
          label: "Replace original message",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "deleteOriginal",
          label: "Delete original message",
          options: yesNoOptions,
        },
        ...messageFields,
      ],
      validate: (config) => {
        if (isBlank(config.responseUrl)) return "Enter a response URL.";
        if (config.deleteOriginal === "yes") return null;
        return validateMessageContent(config);
      },
      run: async ({ config, http, signal }) => {
        const url = responseUrlOf(requiredText(config.responseUrl, "a response URL"));
        const payload: JsonRecord =
          config.deleteOriginal === "yes"
            ? { delete_original: true }
            : {
                ...messagePayloadOf(config),
                response_type: config.responseType,
                ...(config.replaceOriginal === "yes" ? { replace_original: true } : {}),
              };
        await postSlackHookUrl({ http, url, payload, signal, kind: "response_url" });
        return { output: { ok: true, responseUrl: url } };
      },
    },
    send_message: {
      label: "Send Message",
      description: "Post a message or thread reply to a Slack channel.",
      keyPrefix: "slack",
      install: "bot",
      docs: {
        result:
          "{ ok, ts, channelId, threadTs, userId, botId, subtype, text, reactions, files, raw }.",
      },
      output: postMessageOutput,
      config: z.object({
        channel: z.json().default(""),
        ...messageConfigFields,
        replyBroadcast: z.enum(["no", "yes"]).default("no"),
        mrkdwn: z.enum(["yes", "no"]).default("yes"),
        linkNames: z.enum(["no", "yes"]).default("no"),
        metadataEventType: z.json().default(""),
        metadataPayload: z.json().default(""),
        ...identityConfigFields,
      }),
      fields: [
        channelField,
        ...messageFields,
        {
          kind: "select",
          name: "replyBroadcast",
          label: "Also send thread reply to channel",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "mrkdwn",
          label: "Format Slack markdown",
          options: [
            { value: "yes", label: "Yes" },
            { value: "no", label: "No (plain text)" },
          ],
        },
        {
          kind: "select",
          name: "linkNames",
          label: "Find and link @usernames and #channels",
          options: yesNoOptions,
        },
        ...identityFields,
        {
          kind: "text",
          name: "metadataEventType",
          label: "Metadata event type (optional)",
          placeholder: "task_created",
        },
        {
          kind: "code",
          language: "json",
          name: "metadataPayload",
          label: "Metadata JSON payload (optional)",
          placeholder: '{ "id": "123" }',
        },
      ],
      validate: (config) => validateChannel(config) ?? validateMessageContent(config),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.threadTs,
          signal,
        );
        const metadataEventType = textOf(config.metadataEventType).trim();
        const metadata = metadataEventType
          ? {
              event_type: metadataEventType,
              event_payload: isBlank(config.metadataPayload)
                ? {}
                : jsonObjectOf(config.metadataPayload, "Metadata payload"),
            }
          : undefined;
        const payload: JsonRecord = {
          channel,
          ...messagePayloadOf(config),
          mrkdwn: config.mrkdwn === "yes",
          ...(config.linkNames === "yes" ? { link_names: true } : {}),
          ...(config.replyBroadcast === "yes" ? { reply_broadcast: true } : {}),
          ...(metadata ? { metadata } : {}),
        };
        const body = await callSlack({
          http,
          installed,
          methodName: "chat.postMessage",
          json: payload,
          signal,
        });
        const msg = isRecord(body.message) ? body.message : {};
        return {
          output: {
            ok: true,
            ...messageOf(
              { ...msg, ts: body.ts ?? msg.ts ?? null, text: msg.text ?? textOf(config.text) },
              stringOf(body.channel) ?? channel,
            ),
          },
        };
      },
    },
    send_direct_message: {
      label: "Send Direct Message",
      description: "Open a direct message with one or more users and send a message.",
      keyPrefix: "slack_dm",
      install: "bot",
      docs: {
        result: "The posted message in the same shape as Send Message.",
      },
      output: postMessageOutput,
      config: z.object({
        users: z.json().default(""),
        ...messageConfigFields,
        ...identityConfigFields,
      }),
      fields: [
        {
          kind: "text",
          name: "users",
          label: "Users",
          placeholder: "U0123456789 or ada@example.com",
          help: "One user ID or email, or several separated by commas for a group DM.",
        },
        ...messageFields,
        ...identityFields,
      ],
      validate: (config) =>
        (isBlank(config.users) ? "Enter at least one user ID or email." : null) ??
        validateMessageContent(config),
      run: async ({ config, http, installed, signal }) => {
        const userIds = await resolveUserIds({
          http,
          installed,
          users: listInputOf(config.users),
          max: maxDirectMessageUsers,
          signal,
        });
        const opened = await callSlack({
          http,
          installed,
          methodName: "conversations.open",
          json: { users: userIds.join(",") },
          signal,
        });
        const channelRecord = isRecord(opened.channel) ? opened.channel : null;
        const channel = channelRecord ? stringOf(channelRecord.id) : null;
        if (!channel) throw new Error("Slack did not return a direct message channel ID.");

        const payload = { channel, ...messagePayloadOf(config) };
        const body = await callSlack({
          http,
          installed,
          methodName: "chat.postMessage",
          json: payload,
          signal,
        });
        const msg = isRecord(body.message) ? body.message : {};
        return {
          output: {
            ok: true,
            ...messageOf(
              { ...msg, ts: body.ts ?? msg.ts ?? null, text: msg.text ?? textOf(config.text) },
              stringOf(body.channel) ?? channel,
            ),
          },
        };
      },
    },
    send_ephemeral_message: {
      label: "Send Ephemeral Message",
      description: "Post a temporary message visible only to one user in a channel.",
      keyPrefix: "slack_ephemeral",
      install: "bot",
      docs: { result: "{ ok, messageTs, channelId, userId }." },
      output: ephemeralOutput,
      config: z.object({
        channel: z.json().default(""),
        user: z.json().default(""),
        ...messageConfigFields,
      }),
      fields: [channelField, userField, ...messageFields],
      validate: (config) =>
        validateChannel(config) ??
        (isBlank(config.user) ? "Enter a user ID or email." : null) ??
        validateMessageContent(config),
      run: async ({ config, http, installed, signal }) => {
        const [channel, userId] = await Promise.all([
          resolveChannelForAction(http, installed, config.channel, config.threadTs, signal),
          resolveUserId({ http, installed, raw: textOf(config.user), signal }),
        ]);
        const payload = { channel, user: userId, ...messagePayloadOf(config) };
        const body = await callSlack({
          http,
          installed,
          methodName: "chat.postEphemeral",
          json: payload,
          signal,
        });
        return {
          output: {
            ok: true,
            messageTs: stringOf(body.message_ts),
            channelId: channel,
            userId,
          },
        };
      },
    },
    update_message: {
      label: "Update Message",
      description: "Edit the text, blocks, or attachments of an existing Slack message.",
      keyPrefix: "slack_update_msg",
      install: "bot",
      docs: { result: "The updated message in the same shape as Send Message." },
      output: postMessageOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
        text: z.json().default(""),
        blocks: z.json().default(""),
        attachments: z.json().default(""),
      }),
      fields: [channelField, tsField, messageFields[0]!, messageFields[1]!, messageFields[2]!],
      validate: (config) => validateChannelAndTs(config) ?? validateMessageContent(config),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = messageTsOf(config.ts);
        const payload = {
          channel,
          ts,
          ...messagePayloadOf({ ...config, threadTs: "" }),
        };
        const body = await callSlack({
          http,
          installed,
          methodName: "chat.update",
          json: payload,
          signal,
        });
        const msg = isRecord(body.message) ? body.message : {};
        return {
          output: {
            ok: true,
            ...messageOf(
              {
                ...msg,
                ts: body.ts ?? ts,
                text: stringOf(body.text) ?? msg.text ?? textOf(config.text),
              },
              stringOf(body.channel) ?? channel,
            ),
          },
        };
      },
    },
    delete_message: {
      label: "Delete Message",
      description: "Delete a message from a Slack channel.",
      keyPrefix: "slack_delete_msg",
      install: "bot",
      docs: { result: "{ ok, channelId, ts }." },
      output: deleteMessageOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
      }),
      fields: [channelField, tsField],
      validate: validateChannelAndTs,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = messageTsOf(config.ts);
        await callSlack({
          http,
          installed,
          methodName: "chat.delete",
          json: { channel, ts },
          signal,
        });
        return { output: { ok: true, channelId: channel, ts } };
      },
    },
    get_permalink: {
      label: "Get Permalink",
      description: "Get a permanent URL for a Slack message.",
      keyPrefix: "slack_permalink",
      install: "bot",
      docs: { result: "{ channelId, ts, permalink }." },
      output: permalinkOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
      }),
      fields: [channelField, tsField],
      validate: validateChannelAndTs,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = messageTsOf(config.ts);
        const body = await callSlack({
          http,
          installed,
          methodName: "chat.getPermalink",
          query: { channel, message_ts: ts },
          signal,
        });
        return {
          output: {
            channelId: stringOf(body.channel) ?? channel,
            ts,
            permalink: stringOf(body.permalink),
          },
        };
      },
    },
    schedule_message: {
      label: "Schedule Message",
      description: "Schedule a Slack message to be sent at a future time.",
      keyPrefix: "slack_schedule",
      install: "bot",
      docs: { result: "{ id, channelId, postAt, dateCreated, text }." },
      output: scheduledMessageOutput,
      config: z.object({
        channel: z.json().default(""),
        postAt: z.json().default(""),
        ...messageConfigFields,
      }),
      fields: [
        channelField,
        {
          kind: "text",
          name: "postAt",
          label: "Send at",
          placeholder: "2026-01-15T15:00:00Z",
          help: "An ISO date/time or Unix timestamp in seconds. A time without a timezone is read as UTC.",
        },
        ...messageFields,
      ],
      validate: (config) =>
        validateChannel(config) ??
        (isBlank(config.postAt) ? "Enter when to send the message." : null) ??
        validateMessageContent(config),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.threadTs,
          signal,
        );
        const postAt = unixSecondsOf(config.postAt, "Send at");
        const payload = { channel, post_at: postAt, ...messagePayloadOf(config) };
        const body = await callSlack({
          http,
          installed,
          methodName: "chat.scheduleMessage",
          json: payload,
          signal,
        });
        const msg = isRecord(body.message) ? body.message : {};
        return {
          output: {
            id: stringOf(body.scheduled_message_id),
            channelId: stringOf(body.channel) ?? channel,
            postAt: numberOf(body.post_at) ?? postAt,
            dateCreated: null,
            text: stringOf(msg.text) ?? textOf(config.text),
          },
        };
      },
    },
    list_scheduled_messages: {
      label: "List Scheduled Messages",
      description: "List pending scheduled messages in Slack.",
      keyPrefix: "slack_scheduled",
      install: "bot",
      docs: { result: "{ count, hasMore, items }." },
      output: scheduledMessagesOutput,
      config: z.object({
        channel: z.json().default(""),
        limit: z.json().default(String(defaultLimit)),
      }),
      fields: [
        { ...channelField, label: "Channel (optional)", help: "Optional. Filter to one channel." },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const limit = wholeNumberOf(config.limit, "Most results", {
          min: 1,
          max: maxListResults,
          fallback: defaultLimit,
        });
        const channel = isBlank(config.channel)
          ? undefined
          : await resolveChannelId({ http, installed, raw: textOf(config.channel), signal });
        const { items, hasMore } = await listSlackPages({
          http,
          installed,
          methodName: "chat.scheduledMessages.list",
          itemsKey: "scheduled_messages",
          query: channel ? { channel } : undefined,
          limit,
          signal,
        });
        const shaped = items.map(scheduledMessageOf);
        return { output: { count: shaped.length, hasMore, items: shaped } };
      },
    },
    delete_scheduled_message: {
      label: "Delete Scheduled Message",
      description: "Cancel a pending scheduled Slack message.",
      keyPrefix: "slack_delete_scheduled",
      install: "bot",
      docs: { result: "{ ok, channelId, scheduledMessageId }." },
      output: deleteScheduledOutput,
      config: z.object({
        channel: z.json().default(""),
        scheduledMessageId: z.json().default(""),
      }),
      fields: [
        channelField,
        {
          kind: "text",
          name: "scheduledMessageId",
          label: "Scheduled message ID",
          placeholder: "Q0123456789",
        },
      ],
      validate: (config) =>
        validateChannel(config) ??
        (isBlank(config.scheduledMessageId) ? "Enter a scheduled message ID." : null),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const scheduledMessageId = slackIdOf(config.scheduledMessageId, "scheduled message ID");
        await callSlack({
          http,
          installed,
          methodName: "chat.deleteScheduledMessage",
          json: { channel, scheduled_message_id: scheduledMessageId },
          signal,
        });
        return { output: { ok: true, channelId: channel, scheduledMessageId } };
      },
    },
    open_modal: {
      label: "Open or Update Modal",
      description: "Open, push, or update a Slack modal view using a trigger_id or view_id.",
      keyPrefix: "slack_modal",
      install: "bot",
      docs: { result: "{ ok, viewId, externalId, hash, view }." },
      output: viewOutput,
      config: z.object({
        mode: z.enum(["open", "push", "update"]).default("open"),
        triggerId: z.json().default(""),
        viewId: z.json().default(""),
        hash: z.json().default(""),
        view: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "mode",
          label: "Action",
          options: [
            { value: "open", label: "Open modal (views.open)" },
            { value: "push", label: "Push modal onto stack (views.push)" },
            { value: "update", label: "Update existing modal (views.update)" },
          ],
        },
        {
          kind: "text",
          name: "triggerId",
          label: "Trigger ID",
          placeholder: "{{ trigger.triggerId }}",
          help: "Expires 3 seconds after the slash command or interaction.",
          showWhen: { field: "mode", equals: ["open", "push"] },
        },
        {
          kind: "text",
          name: "viewId",
          label: "View ID",
          placeholder: "{{ trigger.viewId }}",
          showWhen: { field: "mode", equals: ["update"] },
        },
        {
          kind: "text",
          name: "hash",
          label: "View hash (optional)",
          showWhen: { field: "mode", equals: ["update"] },
        },
        {
          kind: "code",
          language: "json",
          name: "view",
          label: "View JSON",
          placeholder:
            '{ "type": "modal", "title": { "type": "plain_text", "text": "Details" }, "blocks": [] }',
        },
      ],
      validate: (config) => {
        if (config.mode === "update") {
          if (isBlank(config.viewId)) return "Enter a view ID.";
        } else if (isBlank(config.triggerId)) {
          return "Enter a trigger ID.";
        }
        return isBlank(config.view) ? "Enter the modal view JSON." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const view = jsonObjectOf(config.view, "View");
        const methodName =
          config.mode === "push"
            ? "views.push"
            : config.mode === "update"
              ? "views.update"
              : "views.open";
        const payload: JsonRecord =
          config.mode === "update"
            ? {
                view_id: slackIdOf(config.viewId, "view ID"),
                view,
                ...(optionalText(config.hash) ? { hash: optionalText(config.hash)! } : {}),
              }
            : {
                trigger_id: requiredText(config.triggerId, "a trigger ID"),
                view,
              };
        const body = await callSlack({ http, installed, methodName, json: payload, signal });
        const returnedView = isRecord(body.view) ? body.view : {};
        return {
          output: {
            ok: true,
            viewId: stringOf(returnedView.id),
            externalId: stringOf(returnedView.external_id),
            hash: stringOf(returnedView.hash),
            view: returnedView,
          },
        };
      },
    },
    add_reaction: {
      label: "Add Reaction",
      description: "Add an emoji reaction to a Slack message.",
      keyPrefix: "slack_react",
      install: "bot",
      docs: { result: "{ ok, channelId, ts, emoji }." },
      output: reactionAckOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
        emoji: z.json().default(""),
      }),
      fields: [
        channelField,
        tsField,
        {
          kind: "text",
          name: "emoji",
          label: "Emoji",
          placeholder: "thumbsup",
          help: "Emoji name without colons, or with colons (both work).",
        },
      ],
      validate: (config) =>
        validateChannelAndTs(config) ?? (isBlank(config.emoji) ? "Enter an emoji name." : null),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = messageTsOf(config.ts);
        const name = emojiNameOf(config.emoji);
        await callSlack({
          http,
          installed,
          methodName: "reactions.add",
          json: { channel, timestamp: ts, name },
          signal,
        });
        return { output: { ok: true, channelId: channel, ts, emoji: name } };
      },
    },
    remove_reaction: {
      label: "Remove Reaction",
      description: "Remove an emoji reaction from a Slack message.",
      keyPrefix: "slack_unreact",
      install: "bot",
      docs: { result: "{ ok, channelId, ts, emoji }." },
      output: reactionAckOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
        emoji: z.json().default(""),
      }),
      fields: [
        channelField,
        tsField,
        { kind: "text", name: "emoji", label: "Emoji", placeholder: "thumbsup" },
      ],
      validate: (config) =>
        validateChannelAndTs(config) ?? (isBlank(config.emoji) ? "Enter an emoji name." : null),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = messageTsOf(config.ts);
        const name = emojiNameOf(config.emoji);
        await callSlack({
          http,
          installed,
          methodName: "reactions.remove",
          json: { channel, timestamp: ts, name },
          signal,
        });
        return { output: { ok: true, channelId: channel, ts, emoji: name } };
      },
    },
    get_reactions: {
      label: "Get Reactions",
      description: "Read the reactions on a Slack message.",
      keyPrefix: "slack_reactions",
      install: "bot",
      docs: { result: "{ channelId, ts, reactions }." },
      output: reactionsOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
      }),
      fields: [channelField, tsField],
      validate: validateChannelAndTs,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = messageTsOf(config.ts);
        const body = await callSlack({
          http,
          installed,
          methodName: "reactions.get",
          query: { channel, timestamp: ts, full: "true" },
          signal,
        });
        const message = isRecord(body.message) ? body.message : {};
        return {
          output: {
            channelId: channel,
            ts,
            reactions: messageOf(message, channel).reactions ?? [],
          },
        };
      },
    },
    pin_message: {
      label: "Pin Message",
      description: "Pin a message in a Slack channel.",
      keyPrefix: "slack_pin",
      install: "bot",
      docs: { result: "{ ok, channelId, ts }." },
      output: pinAckOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
      }),
      fields: [channelField, tsField],
      validate: validateChannelAndTs,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = messageTsOf(config.ts);
        await callSlack({
          http,
          installed,
          methodName: "pins.add",
          json: { channel, timestamp: ts },
          signal,
        });
        return { output: { ok: true, channelId: channel, ts } };
      },
    },
    unpin_message: {
      label: "Unpin Message",
      description: "Unpin a message from a Slack channel.",
      keyPrefix: "slack_unpin",
      install: "bot",
      docs: { result: "{ ok, channelId, ts }." },
      output: pinAckOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
      }),
      fields: [channelField, tsField],
      validate: validateChannelAndTs,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = messageTsOf(config.ts);
        await callSlack({
          http,
          installed,
          methodName: "pins.remove",
          json: { channel, timestamp: ts },
          signal,
        });
        return { output: { ok: true, channelId: channel, ts } };
      },
    },
    list_pins: {
      label: "List Pins",
      description: "List pinned items in a Slack channel.",
      keyPrefix: "slack_pins",
      install: "bot",
      docs: { result: "{ channelId, count, items }." },
      output: pinsOutput,
      config: z.object({ channel: z.json().default("") }),
      fields: [channelField],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const body = await callSlack({
          http,
          installed,
          methodName: "pins.list",
          query: { channel },
          signal,
        });
        const items = listOf(body.items).map(pinOf);
        return { output: { channelId: channel, count: items.length, items } };
      },
    },
    add_bookmark: {
      label: "Add Bookmark",
      description: "Add a link bookmark to a Slack channel.",
      keyPrefix: "slack_bookmark",
      install: "bot",
      docs: { result: "{ id, channelId, title, type, link, emoji, dateCreated, dateUpdated }." },
      output: bookmarkOutput,
      config: z.object({
        channel: z.json().default(""),
        title: z.json().default(""),
        link: z.json().default(""),
        emoji: z.json().default(""),
      }),
      fields: [
        channelField,
        { kind: "text", name: "title", label: "Title", placeholder: "Incident Runbook" },
        { kind: "text", name: "link", label: "URL", placeholder: "https://example.com/runbook" },
        { kind: "text", name: "emoji", label: "Emoji (optional)", placeholder: ":book:" },
      ],
      validate: (config) =>
        validateChannel(config) ??
        (isBlank(config.title) ? "Enter a bookmark title." : null) ??
        (isBlank(config.link) ? "Enter a bookmark URL." : null),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const title = requiredText(config.title, "a bookmark title");
        const link = requiredText(config.link, "a bookmark URL");
        const emoji = optionalText(config.emoji);
        const body = await callSlack({
          http,
          installed,
          methodName: "bookmarks.add",
          json: {
            channel_id: channel,
            title,
            type: "link",
            link,
            ...(emoji ? { emoji } : {}),
          },
          signal,
        });
        return { output: bookmarkOf(body.bookmark ?? null) };
      },
    },
    edit_bookmark: {
      label: "Edit Bookmark",
      description: "Update the title, URL, or emoji of an existing bookmark.",
      keyPrefix: "slack_edit_bookmark",
      install: "bot",
      docs: { result: "The updated bookmark in the same shape as Add Bookmark." },
      output: bookmarkOutput,
      config: z.object({
        channel: z.json().default(""),
        bookmarkId: z.json().default(""),
        title: z.json().default(""),
        link: z.json().default(""),
        emoji: z.json().default(""),
      }),
      fields: [
        channelField,
        { kind: "text", name: "bookmarkId", label: "Bookmark ID", placeholder: "Bk0123456789" },
        { kind: "text", name: "title", label: "New title (optional)" },
        { kind: "text", name: "link", label: "New URL (optional)" },
        { kind: "text", name: "emoji", label: "New emoji (optional)", placeholder: ":book:" },
      ],
      validate: (config) =>
        validateChannel(config) ??
        (isBlank(config.bookmarkId) ? "Enter a bookmark ID." : null) ??
        (isBlank(config.title) && isBlank(config.link) && isBlank(config.emoji)
          ? "Change at least one field."
          : null),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const bookmarkId = slackIdOf(config.bookmarkId, "bookmark ID");
        const title = optionalText(config.title);
        const link = optionalText(config.link);
        const emoji = optionalText(config.emoji);
        const body = await callSlack({
          http,
          installed,
          methodName: "bookmarks.edit",
          json: {
            channel_id: channel,
            bookmark_id: bookmarkId,
            ...(title ? { title } : {}),
            ...(link ? { link } : {}),
            ...(emoji ? { emoji } : {}),
          },
          signal,
        });
        return { output: bookmarkOf(body.bookmark ?? null) };
      },
    },
    list_bookmarks: {
      label: "List Bookmarks",
      description: "List bookmarks in a Slack channel.",
      keyPrefix: "slack_bookmarks",
      install: "bot",
      docs: { result: "{ channelId, count, items }." },
      output: bookmarksOutput,
      config: z.object({ channel: z.json().default("") }),
      fields: [channelField],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const body = await callSlack({
          http,
          installed,
          methodName: "bookmarks.list",
          query: { channel_id: channel },
          signal,
        });
        const items = listOf(body.bookmarks).map(bookmarkOf);
        return { output: { channelId: channel, count: items.length, items } };
      },
    },
    remove_bookmark: {
      label: "Remove Bookmark",
      description: "Remove a bookmark from a Slack channel.",
      keyPrefix: "slack_remove_bookmark",
      install: "bot",
      docs: { result: "{ ok, channelId, bookmarkId }." },
      output: deleteBookmarkOutput,
      config: z.object({
        channel: z.json().default(""),
        bookmarkId: z.json().default(""),
      }),
      fields: [
        channelField,
        {
          kind: "text",
          name: "bookmarkId",
          label: "Bookmark ID",
          placeholder: "Bk0123456789",
        },
      ],
      validate: (config) =>
        validateChannel(config) ?? (isBlank(config.bookmarkId) ? "Enter a bookmark ID." : null),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const bookmarkId = slackIdOf(config.bookmarkId, "bookmark ID");
        await callSlack({
          http,
          installed,
          methodName: "bookmarks.remove",
          json: { channel_id: channel, bookmark_id: bookmarkId },
          signal,
        });
        return { output: { ok: true, channelId: channel, bookmarkId } };
      },
    },
    list_channels: {
      label: "List Channels",
      description: "List public, private, or direct message channels in the workspace.",
      keyPrefix: "slack_channels",
      install: "bot",
      docs: { result: "{ count, hasMore, items }." },
      output: channelsOutput,
      config: z.object({
        types: z.enum(channelTypeChoices).default("all"),
        excludeArchived: z.enum(["yes", "no"]).default("yes"),
        limit: z.json().default(String(defaultLimit)),
      }),
      fields: [
        {
          kind: "select",
          name: "types",
          label: "Channel types",
          options: [
            { value: "all", label: "Public and private channels" },
            { value: "public", label: "Public channels only" },
            { value: "private", label: "Private channels only" },
            { value: "dm", label: "Direct and group messages" },
          ],
        },
        {
          kind: "select",
          name: "excludeArchived",
          label: "Hide archived channels",
          options: yesNoOptions,
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const limit = wholeNumberOf(config.limit, "Most results", {
          min: 1,
          max: maxListResults,
          fallback: defaultLimit,
        });
        const { items, hasMore } = await listSlackPages({
          http,
          installed,
          methodName: "conversations.list",
          itemsKey: "channels",
          query: {
            types: conversationTypesOf(config.types),
            exclude_archived: config.excludeArchived === "yes" ? "true" : "false",
          },
          limit,
          signal,
        });
        const shaped = items.map(channelOf);
        return { output: { count: shaped.length, hasMore, items: shaped } };
      },
    },
    list_user_conversations: {
      label: "List User Channels",
      description: "List channels a specific user (or the bot) is a member of.",
      keyPrefix: "slack_user_channels",
      install: "bot",
      docs: { result: "{ count, hasMore, items }." },
      output: channelsOutput,
      config: z.object({
        user: z.json().default(""),
        types: z.enum(channelTypeChoices).default("all"),
        excludeArchived: z.enum(["yes", "no"]).default("yes"),
        limit: z.json().default(String(defaultLimit)),
      }),
      fields: [
        {
          ...userField,
          label: "User (optional)",
          help: "Leave empty for the bot/token user's own conversations.",
        },
        {
          kind: "select",
          name: "types",
          label: "Channel types",
          options: [
            { value: "all", label: "Public and private channels" },
            { value: "public", label: "Public channels only" },
            { value: "private", label: "Private channels only" },
            { value: "dm", label: "Direct and group messages" },
          ],
        },
        {
          kind: "select",
          name: "excludeArchived",
          label: "Hide archived channels",
          options: yesNoOptions,
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const limit = wholeNumberOf(config.limit, "Most results", {
          min: 1,
          max: maxListResults,
          fallback: defaultLimit,
        });
        const userId = isBlank(config.user)
          ? undefined
          : await resolveUserId({ http, installed, raw: textOf(config.user), signal });
        const { items, hasMore } = await listSlackPages({
          http,
          installed,
          methodName: "users.conversations",
          itemsKey: "channels",
          query: {
            types: conversationTypesOf(config.types),
            exclude_archived: config.excludeArchived === "yes" ? "true" : "false",
            ...(userId ? { user: userId } : {}),
          },
          limit,
          signal,
        });
        const shaped = items.map(channelOf);
        return { output: { count: shaped.length, hasMore, items: shaped } };
      },
    },
    get_channel: {
      label: "Get Channel",
      description: "Read details about a Slack channel.",
      keyPrefix: "slack_channel",
      install: "bot",
      docs: { result: "The Slack channel object." },
      output: channelOutput,
      config: z.object({ channel: z.json().default("") }),
      fields: [channelField],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          excludeArchived: false,
          signal,
        });
        const body = await callSlack({
          http,
          installed,
          methodName: "conversations.info",
          query: { channel, include_num_members: "true" },
          signal,
        });
        return { output: channelOf(body.channel ?? null) };
      },
    },
    get_channel_history: {
      label: "Get Channel History",
      description: "Read messages from a Slack channel.",
      keyPrefix: "slack_history",
      install: "bot",
      docs: { result: "{ channelId, count, hasMore, items }." },
      output: messagesListOutput,
      config: z.object({
        channel: z.json().default(""),
        oldest: z.json().default(""),
        latest: z.json().default(""),
        limit: z.json().default(String(defaultLimit)),
      }),
      fields: [
        channelField,
        {
          kind: "text",
          name: "oldest",
          label: "After time (optional)",
          placeholder: "2026-01-15T00:00:00Z",
          help: "Optional. Only messages after this Slack ts or ISO date/time. Without a timezone it is read as UTC.",
        },
        {
          kind: "text",
          name: "latest",
          label: "Before time (optional)",
          placeholder: "2026-01-16T00:00:00Z",
          help: "Optional. Only messages before this Slack ts or ISO date/time. Without a timezone it is read as UTC.",
        },
        limitField,
      ],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const limit = wholeNumberOf(config.limit, "Most results", {
          min: 1,
          max: maxListResults,
          fallback: defaultLimit,
        });
        const oldest = slackHistoryTsOf(config.oldest, "After time");
        const latest = slackHistoryTsOf(config.latest, "Before time");
        const { items, hasMore } = await listSlackPages({
          http,
          installed,
          methodName: "conversations.history",
          itemsKey: "messages",
          query: {
            channel,
            ...(oldest ? { oldest } : {}),
            ...(latest ? { latest } : {}),
          },
          limit,
          signal,
        });
        const shaped = items.map((msg) => messageOf(msg, channel));
        return { output: { channelId: channel, count: shaped.length, hasMore, items: shaped } };
      },
    },
    get_thread_replies: {
      label: "Get Thread Replies",
      description: "Read the parent message and replies in a Slack thread.",
      keyPrefix: "slack_thread",
      install: "bot",
      docs: { result: "{ channelId, count, hasMore, items }." },
      output: messagesListOutput,
      config: z.object({
        channel: z.json().default(""),
        ts: z.json().default(""),
        limit: z.json().default(String(defaultLimit)),
      }),
      fields: [channelField, tsField, limitField],
      validate: validateChannelAndTs,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelForAction(
          http,
          installed,
          config.channel,
          config.ts,
          signal,
        );
        const ts = threadTsOf(config.ts, "thread timestamp");
        const limit = wholeNumberOf(config.limit, "Most results", {
          min: 1,
          max: maxListResults,
          fallback: defaultLimit,
        });
        const { items, hasMore } = await listSlackPages({
          http,
          installed,
          methodName: "conversations.replies",
          itemsKey: "messages",
          query: { channel, ts },
          limit,
          signal,
        });
        const shaped = items.map((msg) => messageOf(msg, channel));
        return { output: { channelId: channel, count: shaped.length, hasMore, items: shaped } };
      },
    },
    create_channel: {
      label: "Create Channel",
      description: "Create a new public or private Slack channel.",
      keyPrefix: "slack_create_channel",
      install: "bot",
      docs: { result: "The created channel in the same shape as Get Channel." },
      output: channelOutput,
      config: z.object({
        name: z.json().default(""),
        isPrivate: z.enum(["no", "yes"]).default("no"),
      }),
      fields: [
        {
          kind: "text",
          name: "name",
          label: "Channel name",
          placeholder: "project-launch",
          help: "Lowercase letters, numbers, hyphens, and underscores (up to 80 characters).",
        },
        {
          kind: "select",
          name: "isPrivate",
          label: "Private channel",
          options: yesNoOptions,
        },
      ],
      validate: (config) => (isBlank(config.name) ? "Enter a channel name." : null),
      run: async ({ config, http, installed, signal }) => {
        const name = newChannelNameOf(config.name);
        const body = await callSlack({
          http,
          installed,
          methodName: "conversations.create",
          json: { name, is_private: config.isPrivate === "yes" },
          signal,
        });
        return { output: channelOf(body.channel ?? null) };
      },
    },
    rename_channel: {
      label: "Rename Channel",
      description: "Rename an existing Slack channel.",
      keyPrefix: "slack_rename_channel",
      install: "bot",
      docs: { result: "The renamed channel in the same shape as Get Channel." },
      output: channelOutput,
      config: z.object({
        channel: z.json().default(""),
        name: z.json().default(""),
      }),
      fields: [
        channelField,
        { kind: "text", name: "name", label: "New name", placeholder: "new-channel-name" },
      ],
      validate: (config) =>
        validateChannel(config) ?? (isBlank(config.name) ? "Enter a new channel name." : null),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const name = newChannelNameOf(config.name);
        const body = await callSlack({
          http,
          installed,
          methodName: "conversations.rename",
          json: { channel, name },
          signal,
        });
        return { output: channelOf(body.channel ?? null) };
      },
    },
    set_channel_topic: {
      label: "Set Channel Topic",
      description: "Update the topic of a Slack channel.",
      keyPrefix: "slack_topic",
      install: "bot",
      docs: { result: "The updated channel in the same shape as Get Channel." },
      output: channelOutput,
      config: z.object({
        channel: z.json().default(""),
        topic: z.json().default(""),
      }),
      fields: [
        channelField,
        { kind: "text", name: "topic", label: "Topic", placeholder: "Release tracking" },
      ],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const body = await callSlack({
          http,
          installed,
          methodName: "conversations.setTopic",
          json: { channel, topic: textOf(config.topic) },
          signal,
        });
        if (isRecord(body.channel) && stringOf(body.channel.id)) {
          return { output: channelOf(body.channel) };
        }
        try {
          const info = await callSlack({
            http,
            installed,
            methodName: "conversations.info",
            query: { channel },
            signal,
          });
          return { output: channelOf(info.channel ?? null) };
        } catch {
          return { output: channelOf({ id: channel, topic: { value: textOf(config.topic) } }) };
        }
      },
    },
    set_channel_purpose: {
      label: "Set Channel Purpose",
      description: "Update the purpose description of a Slack channel.",
      keyPrefix: "slack_purpose",
      install: "bot",
      docs: { result: "The updated channel in the same shape as Get Channel." },
      output: channelOutput,
      config: z.object({
        channel: z.json().default(""),
        purpose: z.json().default(""),
      }),
      fields: [
        channelField,
        {
          kind: "text",
          name: "purpose",
          label: "Purpose",
          placeholder: "Coordinate deployments and alerts",
        },
      ],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const body = await callSlack({
          http,
          installed,
          methodName: "conversations.setPurpose",
          json: { channel, purpose: textOf(config.purpose) },
          signal,
        });
        if (isRecord(body.channel) && stringOf(body.channel.id)) {
          return { output: channelOf(body.channel) };
        }
        try {
          const info = await callSlack({
            http,
            installed,
            methodName: "conversations.info",
            query: { channel },
            signal,
          });
          return { output: channelOf(info.channel ?? null) };
        } catch {
          return { output: channelOf({ id: channel, purpose: { value: textOf(config.purpose) } }) };
        }
      },
    },
    archive_channel: {
      label: "Archive or Unarchive Channel",
      description:
        "Archive or unarchive a Slack channel (unarchiving generally requires a user token).",
      keyPrefix: "slack_archive_channel",
      install: "bot",
      docs: { result: "The channel details after updating archive status." },
      output: channelOutput,
      config: z.object({
        channel: z.json().default(""),
        action: z.enum(["archive", "unarchive"]).default("archive"),
      }),
      fields: [
        channelField,
        {
          kind: "select",
          name: "action",
          label: "Change",
          options: [
            { value: "archive", label: "Archive channel" },
            { value: "unarchive", label: "Unarchive channel (needs user token)" },
          ],
        },
      ],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          excludeArchived: false,
          signal,
        });
        await callSlack({
          http,
          installed,
          methodName:
            config.action === "archive" ? "conversations.archive" : "conversations.unarchive",
          json: { channel },
          signal,
        });
        try {
          const info = await callSlack({
            http,
            installed,
            methodName: "conversations.info",
            query: { channel },
            signal,
          });
          return { output: channelOf(info.channel ?? null) };
        } catch {
          return {
            output: channelOf({ id: channel, is_archived: config.action === "archive" }),
          };
        }
      },
    },
    join_channel: {
      label: "Join Channel",
      description: "Have the Slack bot join an existing public channel.",
      keyPrefix: "slack_join",
      install: "bot",
      docs: { result: "The joined channel in the same shape as Get Channel." },
      output: channelOutput,
      config: z.object({ channel: z.json().default("") }),
      fields: [channelField],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const body = await callSlack({
          http,
          installed,
          methodName: "conversations.join",
          json: { channel },
          signal,
        });
        return { output: channelOf(body.channel ?? null) };
      },
    },
    leave_channel: {
      label: "Leave Channel",
      description: "Remove the Slack bot or user from a channel.",
      keyPrefix: "slack_leave",
      install: "bot",
      docs: { result: "{ ok, channelId }." },
      output: leaveChannelOutput,
      config: z.object({ channel: z.json().default("") }),
      fields: [channelField],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        await callSlack({
          http,
          installed,
          methodName: "conversations.leave",
          json: { channel },
          signal,
        });
        return { output: { ok: true, channelId: channel } };
      },
    },
    invite_to_channel: {
      label: "Invite to Channel",
      description: "Invite one or more users to a Slack channel.",
      keyPrefix: "slack_invite",
      install: "bot",
      docs: { result: "The channel details after inviting users." },
      output: channelOutput,
      config: z.object({
        channel: z.json().default(""),
        users: z.json().default(""),
      }),
      fields: [
        channelField,
        {
          kind: "text",
          name: "users",
          label: "Users",
          placeholder: "U0123456789, ada@example.com",
          help: "One or more user IDs or emails separated by commas.",
        },
      ],
      validate: (config) =>
        validateChannel(config) ??
        (isBlank(config.users) ? "Enter at least one user ID or email." : null),
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const userIds = await resolveUserIds({
          http,
          installed,
          users: listInputOf(config.users),
          max: maxInvitedUsers,
          signal,
        });
        const body = await callSlack({
          http,
          installed,
          methodName: "conversations.invite",
          json: { channel, users: userIds.join(",") },
          signal,
        });
        return { output: channelOf(body.channel ?? null) };
      },
    },
    kick_from_channel: {
      label: "Remove User from Channel",
      description: "Remove a user from a Slack channel.",
      keyPrefix: "slack_kick",
      install: "bot",
      docs: { result: "{ ok, channelId, userIds }." },
      output: channelMemberChangeOutput,
      config: z.object({
        channel: z.json().default(""),
        user: z.json().default(""),
      }),
      fields: [channelField, userField],
      validate: (config) =>
        validateChannel(config) ?? (isBlank(config.user) ? "Enter a user ID or email." : null),
      run: async ({ config, http, installed, signal }) => {
        const [channel, userId] = await Promise.all([
          resolveChannelId({ http, installed, raw: textOf(config.channel), signal }),
          resolveUserId({ http, installed, raw: textOf(config.user), signal }),
        ]);
        await callSlack({
          http,
          installed,
          methodName: "conversations.kick",
          json: { channel, user: userId },
          signal,
        });
        return { output: { ok: true, channelId: channel, userIds: [userId] } };
      },
    },
    list_channel_members: {
      label: "List Channel Members",
      description: "List the user IDs of members in a Slack channel.",
      keyPrefix: "slack_members",
      install: "bot",
      docs: { result: "{ channelId, count, hasMore, members }." },
      output: channelMembersOutput,
      config: z.object({
        channel: z.json().default(""),
        limit: z.json().default(String(defaultLimit)),
      }),
      fields: [channelField, limitField],
      validate: validateChannel,
      run: async ({ config, http, installed, signal }) => {
        const channel = await resolveChannelId({
          http,
          installed,
          raw: textOf(config.channel),
          signal,
        });
        const limit = wholeNumberOf(config.limit, "Most results", {
          min: 1,
          max: maxListResults,
          fallback: defaultLimit,
        });
        const { items, hasMore } = await listSlackPages({
          http,
          installed,
          methodName: "conversations.members",
          itemsKey: "members",
          query: { channel },
          limit,
          signal,
        });
        const members = items.filter((item): item is string => typeof item === "string");
        return { output: { channelId: channel, count: members.length, hasMore, members } };
      },
    },
    get_user: {
      label: "Get User",
      description: "Look up a Slack user by user ID or email address.",
      keyPrefix: "slack_user",
      install: "bot",
      docs: { result: "The Slack user profile and metadata." },
      output: userOutput,
      config: z.object({ user: z.json().default("") }),
      fields: [userField],
      validate: (config) => (isBlank(config.user) ? "Enter a user ID or email." : null),
      run: async ({ config, http, installed, signal }) => {
        const raw = textOf(config.user).trim().replace(/^@/, "");
        if (!raw) throw new Error("Enter a user ID or email.");
        if (raw.includes("@")) {
          const body = await callSlack({
            http,
            installed,
            methodName: "users.lookupByEmail",
            query: { email: raw },
            signal,
          });
          return { output: userOf(body.user ?? null) };
        }
        const userId = await resolveUserId({ http, installed, raw, signal });
        const body = await callSlack({
          http,
          installed,
          methodName: "users.info",
          query: { user: userId },
          signal,
        });
        return { output: userOf(body.user ?? null) };
      },
    },
    list_users: {
      label: "List Users",
      description: "List members in the Slack workspace.",
      keyPrefix: "slack_users",
      install: "bot",
      docs: { result: "{ count, hasMore, items }." },
      output: usersOutput,
      config: z.object({
        includeBots: z.enum(["yes", "no"]).default("no"),
        includeDeleted: z.enum(["no", "yes"]).default("no"),
        limit: z.json().default(String(defaultLimit)),
      }),
      fields: [
        {
          kind: "select",
          name: "includeBots",
          label: "Include bots",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "includeDeleted",
          label: "Include deactivated accounts",
          options: yesNoOptions,
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const limit = wholeNumberOf(config.limit, "Most results", {
          min: 1,
          max: maxListResults,
          fallback: defaultLimit,
        });
        const includeBots = config.includeBots === "yes";
        const includeDeleted = config.includeDeleted === "yes";
        const members: JsonRecord[] = [];
        let cursor = "";
        let hasMore = false;

        while (members.length < limit) {
          const body = await callSlack({
            http,
            installed,
            methodName: "users.list",
            query: {
              limit: "200",
              ...(cursor ? { cursor } : {}),
            },
            signal,
          });
          const batch = listOf(body.members);
          let overflow = false;
          for (const entry of batch) {
            if (!isRecord(entry)) continue;
            if (!includeBots && entry.is_bot === true) continue;
            if (!includeDeleted && entry.deleted === true) continue;
            if (members.length >= limit) {
              overflow = true;
              break;
            }
            members.push(userOf(entry));
          }
          const meta = isRecord(body.response_metadata) ? body.response_metadata : null;
          const nextCursor = meta ? (stringOf(meta.next_cursor)?.trim() ?? "") : "";
          if (overflow || (members.length >= limit && Boolean(nextCursor))) {
            hasMore = true;
            break;
          }
          if (!nextCursor) {
            hasMore = false;
            break;
          }
          cursor = nextCursor;
        }

        return { output: { count: members.length, hasMore, items: members } };
      },
    },
    get_user_presence: {
      label: "Get User Presence",
      description: "Check whether a Slack user is active or away.",
      keyPrefix: "slack_presence",
      install: "bot",
      docs: {
        result:
          "{ userId, presence, online, autoAway, manualAway, connectionCount, lastActivity }.",
      },
      output: presenceOutput,
      config: z.object({ user: z.json().default("") }),
      fields: [userField],
      validate: (config) => (isBlank(config.user) ? "Enter a user ID or email." : null),
      run: async ({ config, http, installed, signal }) => {
        const userId = await resolveUserId({ http, installed, raw: textOf(config.user), signal });
        const body = await callSlack({
          http,
          installed,
          methodName: "users.getPresence",
          query: { user: userId },
          signal,
        });
        return {
          output: {
            userId,
            presence: stringOf(body.presence),
            online: typeof body.online === "boolean" ? body.online : null,
            autoAway: typeof body.auto_away === "boolean" ? body.auto_away : null,
            manualAway: typeof body.manual_away === "boolean" ? body.manual_away : null,
            connectionCount: numberOf(body.connection_count),
            lastActivity: numberOf(body.last_activity),
          },
        };
      },
    },
    set_user_status: {
      label: "Set User Status",
      description: "Set a user's Slack status text, emoji, and optional expiration.",
      keyPrefix: "slack_status",
      install: "bot",
      docs: {
        result:
          "{ ok, statusText, statusEmoji, statusExpiration }. Requires a user token (xoxp-...) with users.profile:write.",
      },
      output: statusOutput,
      config: z.object({
        statusText: z.json().default(""),
        statusEmoji: z.json().default(""),
        expiration: z.json().default(""),
        user: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "statusText",
          label: "Status text",
          placeholder: "In a meeting",
          help: "Leave empty to clear the status.",
        },
        {
          kind: "text",
          name: "statusEmoji",
          label: "Status emoji (optional)",
          placeholder: ":spiral_calendar_pad:",
        },
        {
          kind: "text",
          name: "expiration",
          label: "Clear at (optional)",
          placeholder: "2026-01-15T18:00:00Z",
          help: "Optional. An ISO date/time or Unix timestamp in seconds. A time without a timezone is read as UTC.",
        },
        {
          kind: "text",
          name: "user",
          label: "User (optional)",
          placeholder: "Leave empty for token owner",
          help: "Optional. Workspace admins can pass another user ID or email.",
        },
      ],
      run: async ({ config, http, installed, signal }) => {
        const statusText = textOf(config.statusText).trim();
        const statusEmoji = statusEmojiOf(config.statusEmoji);
        const statusExpiration = optionalUnixSecondsOf(config.expiration, "Clear at") ?? 0;
        const user = isBlank(config.user)
          ? undefined
          : await resolveUserId({ http, installed, raw: textOf(config.user), signal });
        const body = await callSlack({
          http,
          installed,
          methodName: "users.profile.set",
          json: {
            ...(user ? { user } : {}),
            profile: {
              status_text: statusText,
              status_emoji: statusEmoji,
              status_expiration: statusExpiration,
            },
          },
          signal,
        });
        const profile = isRecord(body.profile) ? body.profile : {};
        return {
          output: {
            ok: true,
            statusText: stringOf(profile.status_text) ?? statusText,
            statusEmoji: stringOf(profile.status_emoji) ?? statusEmoji,
            statusExpiration: numberOf(profile.status_expiration) ?? statusExpiration,
          },
        };
      },
    },
    list_usergroups: {
      label: "List User Groups",
      description: "List user groups in the Slack workspace.",
      keyPrefix: "slack_usergroups",
      install: "bot",
      docs: { result: "{ count, items }." },
      output: usergroupsOutput,
      config: z.object({
        includeUsers: z.enum(["yes", "no"]).default("yes"),
        includeDisabled: z.enum(["no", "yes"]).default("no"),
      }),
      fields: [
        {
          kind: "select",
          name: "includeUsers",
          label: "Include member IDs",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "includeDisabled",
          label: "Include disabled groups",
          options: yesNoOptions,
        },
      ],
      run: async ({ config, http, installed, signal }) => {
        const body = await callSlack({
          http,
          installed,
          methodName: "usergroups.list",
          query: {
            include_users: config.includeUsers === "yes" ? "true" : "false",
            include_disabled: config.includeDisabled === "yes" ? "true" : "false",
            include_count: "true",
          },
          signal,
        });
        const items = listOf(body.usergroups).map(usergroupOf);
        return { output: { count: items.length, items } };
      },
    },
    manage_usergroup: {
      label: "Manage User Group",
      description: "Create, update, enable, or disable a Slack user group.",
      keyPrefix: "slack_usergroup",
      install: "bot",
      docs: { result: "The created or updated user group." },
      output: usergroupOutput,
      config: z.object({
        action: z.enum(["create", "update", "enable", "disable"]).default("create"),
        usergroup: z.json().default(""),
        name: z.json().default(""),
        handle: z.json().default(""),
        description: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "action",
          label: "Action",
          options: [
            { value: "create", label: "Create user group" },
            { value: "update", label: "Update user group" },
            { value: "enable", label: "Enable user group" },
            { value: "disable", label: "Disable user group" },
          ],
        },
        {
          kind: "text",
          name: "usergroup",
          label: "User group ID",
          placeholder: "S0123456789",
          showWhen: { field: "action", equals: ["update", "enable", "disable"] },
        },
        {
          kind: "text",
          name: "name",
          label: "Display name",
          placeholder: "On-Call",
          showWhen: { field: "action", equals: ["create", "update"] },
        },
        {
          kind: "text",
          name: "handle",
          label: "Mention handle (optional)",
          placeholder: "oncall",
          showWhen: { field: "action", equals: ["create", "update"] },
        },
        {
          kind: "text",
          name: "description",
          label: "Description (optional)",
          showWhen: { field: "action", equals: ["create", "update"] },
        },
      ],
      validate: (config) => {
        if (config.action === "create") {
          return isBlank(config.name) ? "Enter a user group name." : null;
        }
        if (isBlank(config.usergroup)) return "Enter a user group ID.";
        if (
          config.action === "update" &&
          isBlank(config.name) &&
          isBlank(config.handle) &&
          isBlank(config.description)
        ) {
          return "Enter a new name, handle, or description.";
        }
        return null;
      },
      run: async ({ config, http, installed, signal }) => {
        if (config.action === "create") {
          const name = requiredText(config.name, "a user group name");
          const handle = optionalText(config.handle)?.replace(/^@/, "");
          const description = optionalText(config.description);
          const body = await callSlack({
            http,
            installed,
            methodName: "usergroups.create",
            json: {
              name,
              ...(handle ? { handle } : {}),
              ...(description ? { description } : {}),
            },
            signal,
          });
          return { output: usergroupOf(body.usergroup ?? null) };
        }
        const usergroup = slackIdOf(config.usergroup, "user group ID");
        if (config.action === "enable" || config.action === "disable") {
          const body = await callSlack({
            http,
            installed,
            methodName: config.action === "enable" ? "usergroups.enable" : "usergroups.disable",
            json: { usergroup },
            signal,
          });
          return { output: usergroupOf(body.usergroup ?? null) };
        }
        const name = optionalText(config.name);
        const handle = optionalText(config.handle)?.replace(/^@/, "");
        const description = optionalText(config.description);
        if (!name && !handle && !description) {
          throw new Error("Enter a new name, handle, or description.");
        }
        const body = await callSlack({
          http,
          installed,
          methodName: "usergroups.update",
          json: {
            usergroup,
            ...(name ? { name } : {}),
            ...(handle ? { handle } : {}),
            ...(description ? { description } : {}),
          },
          signal,
        });
        return { output: usergroupOf(body.usergroup ?? null) };
      },
    },
    update_usergroup_members: {
      label: "Update User Group Members",
      description: "Replace the list of members in a Slack user group.",
      keyPrefix: "slack_usergroup_members",
      install: "bot",
      docs: { result: "The updated user group." },
      output: usergroupOutput,
      config: z.object({
        usergroup: z.json().default(""),
        users: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "usergroup",
          label: "User group ID",
          placeholder: "S0123456789",
        },
        {
          kind: "text",
          name: "users",
          label: "Users",
          placeholder: "U0123456789, ada@example.com",
          help: "All user IDs or emails that should belong to this group.",
        },
      ],
      validate: (config) =>
        (isBlank(config.usergroup) ? "Enter a user group ID." : null) ??
        (isBlank(config.users) ? "Enter at least one user ID or email." : null),
      run: async ({ config, http, installed, signal }) => {
        const usergroup = slackIdOf(config.usergroup, "user group ID");
        const userIds = await resolveUserIds({
          http,
          installed,
          users: listInputOf(config.users),
          max: maxGroupUsers,
          signal,
        });
        const body = await callSlack({
          http,
          installed,
          methodName: "usergroups.users.update",
          json: { usergroup, users: userIds.join(",") },
          signal,
        });
        return { output: usergroupOf(body.usergroup ?? null) };
      },
    },
    upload_file: {
      label: "Upload File",
      description: "Upload a file or text content to Slack and optionally share it to a channel.",
      keyPrefix: "slack_upload",
      install: "bot",
      docs: { result: "The uploaded Slack file details." },
      output: fileInfoOutput,
      config: z.object({
        source: z.enum(["file", "text"]).default("file"),
        file: z.json().default(null),
        content: z.json().default(""),
        filename: z.json().default(""),
        title: z.json().default(""),
        channel: z.json().default(""),
        threadTs: z.json().default(""),
        initialComment: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "source",
          label: "Content",
          options: [
            { value: "file", label: "From a file value" },
            { value: "text", label: "From text" },
          ],
        },
        {
          kind: "text",
          name: "file",
          label: "File",
          placeholder: "{{ nodes.drive_download_1.file }}",
          showWhen: { field: "source", equals: ["file"] },
        },
        {
          kind: "textarea",
          name: "content",
          label: "Text content",
          rows: 5,
          placeholder: "CSV, JSON, or plain text content",
          showWhen: { field: "source", equals: ["text"] },
        },
        {
          kind: "text",
          name: "filename",
          label: "Filename",
          placeholder: "report.txt",
          help: "Required for text uploads. Optional for file values (defaults to the file's name).",
        },
        {
          kind: "text",
          name: "title",
          label: "Title (optional)",
          placeholder: "Daily Report",
        },
        {
          ...channelField,
          label: "Channel (optional)",
          help: "Optional. Share the file to this channel ID or #name.",
        },
        {
          kind: "text",
          name: "threadTs",
          label: "Thread timestamp (optional)",
          placeholder: "1700000000.123456",
        },
        {
          kind: "textarea",
          name: "initialComment",
          label: "Message with file (optional)",
          rows: 2,
          placeholder: "Here is today's report.",
        },
      ],
      validate: (config) => {
        if (!isBlank(config.threadTs) && isBlank(config.channel)) {
          return "Choose a channel when sharing a file into a thread.";
        }
        if (config.source === "text") {
          if (isBlank(config.content)) return "Enter the text content to upload.";
          if (isBlank(config.filename)) return "Enter a filename.";
          return null;
        }
        return isBlank(config.file) ? "Choose or pass a file to upload." : null;
      },
      run: async ({ config, http, files, limits, installed, signal }) => {
        const threadTs = optionalThreadTsOf(config.threadTs);
        if (threadTs && isBlank(config.channel)) {
          throw new Error("Choose a channel when sharing a file into a thread.");
        }
        const channelId = isBlank(config.channel)
          ? undefined
          : await resolveChannelId({ http, installed, raw: textOf(config.channel), signal });
        const title = optionalText(config.title);
        const initialComment = optionalText(config.initialComment);

        const checkSize = (name: string, size: number) => {
          const max = limits.maxHttpRequestBytes;
          if (size <= max) return;
          const megabytes = (count: number) => Math.round((count / 1024 / 1024) * 10) / 10;
          throw new Error(
            `${name} is ${megabytes(size)} MB, and a file uploaded to Slack from here can be at most ${megabytes(max)} MB.`,
          );
        };

        let bytes: Uint8Array;
        let filename: string;
        if (config.source === "text") {
          const text = textOf(config.content);
          if (!text) throw new Error("Enter the text content to upload.");
          bytes = bytesOfText(text);
          filename = requiredText(config.filename, "a filename");
          checkSize(filename, bytes.byteLength);
        } else {
          if (!isFileValue(config.file)) {
            throw new Error("Pass a file value from another node, such as {{ nodes.step.file }}.");
          }
          checkSize(config.file.name || "The file", config.file.size);
          bytes = await files.bytes(config.file, limits.maxFileBytes);
          filename = optionalText(config.filename) ?? (config.file.name || "file");
        }

        const uploadInfo = await callSlack({
          http,
          installed,
          methodName: "files.getUploadURLExternal",
          form: { filename, length: String(bytes.byteLength) },
          signal,
        });
        const uploadUrl = stringOf(uploadInfo.upload_url);
        const fileId = stringOf(uploadInfo.file_id);
        if (!uploadUrl || !fileId) {
          throw new Error("Slack did not return an upload URL and file ID.");
        }

        const uploadResponse = await http.request({
          method: "POST",
          url: uploadUrl,
          headers: { "Content-Type": "application/octet-stream" },
          bodyBytes: bytes,
          failOnErrorStatus: false,
        });
        if (uploadResponse.status >= 400) {
          throw new Error(`Slack file upload failed with status ${uploadResponse.status}.`);
        }

        const completed = await callSlack({
          http,
          installed,
          methodName: "files.completeUploadExternal",
          json: {
            files: [{ id: fileId, ...(title ? { title } : {}) }],
            ...(channelId ? { channel_id: channelId } : {}),
            ...(threadTs ? { thread_ts: threadTs } : {}),
            ...(initialComment ? { initial_comment: initialComment } : {}),
          },
          signal,
        });
        const completedFiles = listOf(completed.files);
        const first = completedFiles[0];
        return {
          output: fileOf(first ?? { id: fileId, name: filename, title: title ?? filename }),
        };
      },
    },
    list_files: {
      label: "List Files",
      description: "List files uploaded to Slack, optionally filtered by channel or user.",
      keyPrefix: "slack_files",
      install: "bot",
      docs: { result: "{ count, total, hasMore, items }." },
      output: filesListOutput,
      config: z.object({
        channel: z.json().default(""),
        user: z.json().default(""),
        types: z.json().default(""),
        limit: z.json().default("50"),
        page: z.json().default("1"),
      }),
      fields: [
        { ...channelField, label: "Channel (optional)" },
        { ...userField, label: "User (optional)" },
        {
          kind: "text",
          name: "types",
          label: "File types (optional)",
          placeholder: "images,pdfs",
          help: "Comma-separated Slack file types: all, spaces, snippets, images, gdocs, zips, pdfs.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Results per page",
          help: "From 1 to 100. Default 50.",
        },
        {
          kind: "text",
          name: "page",
          label: "Page",
          help: "From 1 to 100. Default 1.",
        },
      ],
      run: async ({ config, http, installed, signal }) => {
        const count = wholeNumberOf(config.limit, "Results per page", {
          min: 1,
          max: 100,
          fallback: 50,
        });
        const pageNum = wholeNumberOf(config.page, "Page", {
          min: 1,
          max: 100,
          fallback: 1,
        });
        const channel = isBlank(config.channel)
          ? undefined
          : await resolveChannelId({ http, installed, raw: textOf(config.channel), signal });
        const user = isBlank(config.user)
          ? undefined
          : await resolveUserId({ http, installed, raw: textOf(config.user), signal });
        const types = optionalText(config.types);
        const body = await callSlack({
          http,
          installed,
          methodName: "files.list",
          query: {
            count: String(count),
            page: String(pageNum),
            ...(channel ? { channel } : {}),
            ...(user ? { user } : {}),
            ...(types ? { types } : {}),
          },
          signal,
        });
        const items = listOf(body.files).map(fileOf);
        const paging = isRecord(body.paging) ? body.paging : null;
        const total = (paging ? numberOf(paging.total) : null) ?? items.length;
        const pages = (paging ? numberOf(paging.pages) : null) ?? 1;
        const page = (paging ? numberOf(paging.page) : null) ?? 1;
        return { output: { count: items.length, total, hasMore: page < pages, items } };
      },
    },
    get_file_info: {
      label: "Get File Info",
      description: "Read metadata for a Slack file.",
      keyPrefix: "slack_file_info",
      install: "bot",
      docs: { result: "The Slack file metadata." },
      output: fileInfoOutput,
      config: z.object({ fileId: z.json().default("") }),
      fields: [{ kind: "text", name: "fileId", label: "File ID", placeholder: "F0123456789" }],
      validate: (config) => (isBlank(config.fileId) ? "Enter a file ID." : null),
      run: async ({ config, http, installed, signal }) => {
        const fileId = slackIdOf(config.fileId, "file ID");
        const body = await callSlack({
          http,
          installed,
          methodName: "files.info",
          query: { file: fileId },
          signal,
        });
        return { output: fileOf(body.file ?? null) };
      },
    },
    download_file: {
      label: "Download File",
      description: "Download a Slack file so later nodes can use it.",
      keyPrefix: "slack_download",
      install: "bot",
      docs: { result: "{ file, info }. file can be passed to other nodes that accept files." },
      output: downloadedFileOutput,
      config: z.object({ fileId: z.json().default("") }),
      fields: [{ kind: "text", name: "fileId", label: "File ID", placeholder: "F0123456789" }],
      validate: (config) => (isBlank(config.fileId) ? "Enter a file ID." : null),
      run: async ({ config, http, installed, signal }) => {
        const fileId = slackIdOf(config.fileId, "file ID");
        const body = await callSlack({
          http,
          installed,
          methodName: "files.info",
          query: { file: fileId },
          signal,
        });
        const rawFile = isRecord(body.file) ? body.file : null;
        if (rawFile && stringOf(rawFile.mode) === "external") {
          throw new Error(
            "That Slack file is hosted externally (for example in Google Drive) and cannot be downloaded from Slack directly.",
          );
        }
        const info = fileOf(body.file ?? null);
        const downloadUrl = stringOf(info.downloadUrl);
        if (!downloadUrl) throw new Error("Slack did not provide a download URL for that file.");

        const expectedMime = stringOf(info.mimeType) ?? undefined;
        const download = {
          url: downloadUrl,
          headers: { Authorization: `Bearer ${botTokenOf(installed)}` },
          failOnErrorStatus: false,
        };
        const isLoginPage = (status: number, headers: Record<string, string>) =>
          status < 400 &&
          expectedMime !== "text/html" &&
          (headers["content-type"]?.toLowerCase() ?? "").includes("text/html");
        const loginPageFailure =
          "Slack returned an HTML login page instead of the file. Make sure the token has the files:read scope.";
        // Downloading stores the file, so the kind of answer is looked at before that.
        const probed = await http.request({ ...download, method: "HEAD" });
        if (isLoginPage(probed.status, probed.headers)) throw new Error(loginPageFailure);
        const downloaded = await http.downloadFile(download, {
          name: stringOf(info.name) ?? `${fileId}`,
          mimeType: expectedMime,
        });
        if (downloaded.status >= 400) {
          throw new Error(`Slack file download failed with status ${downloaded.status}.`);
        }
        if (isLoginPage(downloaded.status, downloaded.headers)) throw new Error(loginPageFailure);
        if (!downloaded.file) {
          throw new Error("Slack did not send the file.");
        }
        return { output: { file: downloaded.file, info } };
      },
    },
    delete_file: {
      label: "Delete File",
      description: "Delete a file from Slack.",
      keyPrefix: "slack_delete_file",
      install: "bot",
      docs: { result: "{ ok, fileId }." },
      output: deleteFileOutput,
      config: z.object({ fileId: z.json().default("") }),
      fields: [{ kind: "text", name: "fileId", label: "File ID", placeholder: "F0123456789" }],
      validate: (config) => (isBlank(config.fileId) ? "Enter a file ID." : null),
      run: async ({ config, http, installed, signal }) => {
        const fileId = slackIdOf(config.fileId, "file ID");
        await callSlack({
          http,
          installed,
          methodName: "files.delete",
          json: { file: fileId },
          signal,
        });
        return { output: { ok: true, fileId } };
      },
    },
    search_messages: {
      label: "Search Messages",
      description:
        "Search messages across Slack. Requires a user token (xoxp-...) with search:read.",
      keyPrefix: "slack_search",
      install: "bot",
      docs: { result: "{ query, total, count, items }." },
      output: searchMessagesOutput,
      config: z.object({
        query: z.json().default(""),
        sort: z.enum(searchSortModes).default("timestamp"),
        sortDir: z.enum(sortDirections).default("desc"),
        limit: z.json().default("20"),
        page: z.json().default("1"),
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Search query",
          placeholder: "in:#ops deploy failed",
        },
        {
          kind: "select",
          name: "sort",
          label: "Sort by",
          options: [
            { value: "timestamp", label: "Most recent" },
            { value: "score", label: "Relevance" },
          ],
        },
        {
          kind: "select",
          name: "sortDir",
          label: "Order",
          options: [
            { value: "desc", label: "Descending" },
            { value: "asc", label: "Ascending" },
          ],
        },
        {
          kind: "text",
          name: "limit",
          label: "Results per page",
          help: "From 1 to 100. Default 20.",
        },
        {
          kind: "text",
          name: "page",
          label: "Page",
          help: "From 1 to 100. Default 1.",
        },
      ],
      validate: (config) => (isBlank(config.query) ? "Enter a search query." : null),
      run: async ({ config, http, installed, signal }) => {
        const query = requiredText(config.query, "a search query");
        const count = wholeNumberOf(config.limit, "Results per page", {
          min: 1,
          max: 100,
          fallback: 20,
        });
        const page = wholeNumberOf(config.page, "Page", { min: 1, max: 100, fallback: 1 });
        const body = await callSlack({
          http,
          installed,
          methodName: "search.messages",
          query: {
            query,
            sort: config.sort,
            sort_dir: config.sortDir,
            count: String(count),
            page: String(page),
          },
          signal,
        });
        const messages = isRecord(body.messages) ? body.messages : {};
        const matches = listOf(messages.matches)
          .filter(isRecord)
          .map((match) => {
            const channel = isRecord(match.channel) ? match.channel : null;
            return {
              ts: stringOf(match.ts),
              channelId: channel ? stringOf(channel.id) : null,
              channelName: channel ? stringOf(channel.name) : null,
              userId: stringOf(match.user),
              username: stringOf(match.username),
              text: stringOf(match.text) ?? "",
              permalink: stringOf(match.permalink),
            };
          });
        return {
          output: {
            query,
            total: numberOf(messages.total) ?? matches.length,
            count: matches.length,
            items: matches,
          },
        };
      },
    },
    search_files: {
      label: "Search Files",
      description: "Search files across Slack. Requires a user token (xoxp-...) with search:read.",
      keyPrefix: "slack_search_files",
      install: "bot",
      docs: { result: "{ query, total, count, items }." },
      output: searchFilesOutput,
      config: z.object({
        query: z.json().default(""),
        sort: z.enum(searchSortModes).default("timestamp"),
        sortDir: z.enum(sortDirections).default("desc"),
        limit: z.json().default("20"),
        page: z.json().default("1"),
      }),
      fields: [
        { kind: "text", name: "query", label: "Search query", placeholder: "quarterly report" },
        {
          kind: "select",
          name: "sort",
          label: "Sort by",
          options: [
            { value: "timestamp", label: "Most recent" },
            { value: "score", label: "Relevance" },
          ],
        },
        {
          kind: "select",
          name: "sortDir",
          label: "Order",
          options: [
            { value: "desc", label: "Descending" },
            { value: "asc", label: "Ascending" },
          ],
        },
        {
          kind: "text",
          name: "limit",
          label: "Results per page",
          help: "From 1 to 100. Default 20.",
        },
        { kind: "text", name: "page", label: "Page", help: "From 1 to 100. Default 1." },
      ],
      validate: (config) => (isBlank(config.query) ? "Enter a search query." : null),
      run: async ({ config, http, installed, signal }) => {
        const query = requiredText(config.query, "a search query");
        const count = wholeNumberOf(config.limit, "Results per page", {
          min: 1,
          max: 100,
          fallback: 20,
        });
        const page = wholeNumberOf(config.page, "Page", { min: 1, max: 100, fallback: 1 });
        const body = await callSlack({
          http,
          installed,
          methodName: "search.files",
          query: {
            query,
            sort: config.sort,
            sort_dir: config.sortDir,
            count: String(count),
            page: String(page),
          },
          signal,
        });
        const files = isRecord(body.files) ? body.files : {};
        const matches = listOf(files.matches).map(fileOf);
        return {
          output: {
            query,
            total: numberOf(files.total) ?? matches.length,
            count: matches.length,
            items: matches,
          },
        };
      },
    },
    add_reminder: {
      label: "Add Reminder",
      description:
        "Create a Slack reminder. Requires a user token (xoxp-...) with reminders:write.",
      keyPrefix: "slack_reminder",
      install: "bot",
      docs: { result: "{ id, text, userId, creatorId, time, completeTs, recurring }." },
      output: reminderOutput,
      config: z.object({
        text: z.json().default(""),
        time: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "text",
          label: "Reminder",
          placeholder: "Follow up on PR #42",
        },
        {
          kind: "text",
          name: "time",
          label: "When",
          placeholder: "in 30 minutes",
          help: "Natural text like 'in 15 minutes' or 'tomorrow at 9am', or a Unix timestamp / ISO date. A date without a timezone is read as UTC.",
        },
      ],
      validate: (config) =>
        (isBlank(config.text) ? "Enter reminder text." : null) ??
        (isBlank(config.time) ? "Enter when the reminder should fire." : null),
      run: async ({ config, http, installed, signal }) => {
        const text = requiredText(config.text, "reminder text");
        const rawTime = requiredText(config.time, "when the reminder should fire");
        let time: string | number = rawTime;
        if (/^\d+$/.test(rawTime)) {
          const seconds = Number(rawTime);
          if (seconds >= 1e12) {
            throw new Error("When looks like milliseconds. Pass Unix seconds instead.");
          }
          time = seconds;
        } else if (/^\d{4}-\d{2}-\d{2}/.test(rawTime) && !Number.isNaN(utcMillisOf(rawTime))) {
          time = Math.floor(utcMillisOf(rawTime) / 1000);
        }
        const body = await callSlack({
          http,
          installed,
          methodName: "reminders.add",
          json: { text, time },
          signal,
        });
        return { output: reminderOf(body.reminder ?? null) };
      },
    },
    complete_reminder: {
      label: "Complete Reminder",
      description: "Mark a Slack reminder as complete.",
      keyPrefix: "slack_complete_reminder",
      install: "bot",
      docs: { result: "{ ok, reminderId }." },
      output: deleteReminderOutput,
      config: z.object({ reminderId: z.json().default("") }),
      fields: [
        { kind: "text", name: "reminderId", label: "Reminder ID", placeholder: "Rm0123456789" },
      ],
      validate: (config) => (isBlank(config.reminderId) ? "Enter a reminder ID." : null),
      run: async ({ config, http, installed, signal }) => {
        const reminderId = slackIdOf(config.reminderId, "reminder ID");
        await callSlack({
          http,
          installed,
          methodName: "reminders.complete",
          json: { reminder: reminderId },
          signal,
        });
        return { output: { ok: true, reminderId } };
      },
    },
    list_reminders: {
      label: "List Reminders",
      description: "List reminders for the token user.",
      keyPrefix: "slack_reminders",
      install: "bot",
      docs: { result: "{ count, items }." },
      output: remindersOutput,
      config: z.object({}),
      fields: [],
      run: async ({ http, installed, signal }) => {
        const body = await callSlack({
          http,
          installed,
          methodName: "reminders.list",
          signal,
        });
        const items = listOf(body.reminders).map(reminderOf);
        return { output: { count: items.length, items } };
      },
    },
    delete_reminder: {
      label: "Delete Reminder",
      description: "Delete a Slack reminder.",
      keyPrefix: "slack_delete_reminder",
      install: "bot",
      docs: { result: "{ ok, reminderId }." },
      output: deleteReminderOutput,
      config: z.object({ reminderId: z.json().default("") }),
      fields: [
        { kind: "text", name: "reminderId", label: "Reminder ID", placeholder: "Rm0123456789" },
      ],
      validate: (config) => (isBlank(config.reminderId) ? "Enter a reminder ID." : null),
      run: async ({ config, http, installed, signal }) => {
        const reminderId = slackIdOf(config.reminderId, "reminder ID");
        await callSlack({
          http,
          installed,
          methodName: "reminders.delete",
          json: { reminder: reminderId },
          signal,
        });
        return { output: { ok: true, reminderId } };
      },
    },
    get_team_info: {
      label: "Get Workspace Info",
      description: "Read metadata about the Slack workspace.",
      keyPrefix: "slack_team",
      install: "bot",
      docs: { result: "{ id, name, domain, emailDomain, iconUrl, enterpriseId, enterpriseName }." },
      output: teamOutput,
      config: z.object({}),
      fields: [],
      run: async ({ http, installed, signal }) => {
        const body = await callSlack({
          http,
          installed,
          methodName: "team.info",
          signal,
        });
        const team = isRecord(body.team) ? body.team : {};
        const icon = isRecord(team.icon) ? team.icon : null;
        return {
          output: {
            id: stringOf(team.id),
            name: stringOf(team.name),
            domain: stringOf(team.domain),
            emailDomain: stringOf(team.email_domain),
            iconUrl: icon ? (stringOf(icon.image_132) ?? stringOf(icon.image_88)) : null,
            enterpriseId: stringOf(team.enterprise_id),
            enterpriseName: stringOf(team.enterprise_name),
          },
        };
      },
    },
    list_emoji: {
      label: "List Custom Emoji",
      description: "List custom emoji in the Slack workspace.",
      keyPrefix: "slack_emoji",
      install: "bot",
      docs: { result: "{ count, emoji }." },
      output: emojiListOutput,
      config: z.object({}),
      fields: [],
      run: async ({ http, installed, signal }) => {
        const body = await callSlack({
          http,
          installed,
          methodName: "emoji.list",
          signal,
        });
        const emoji = isRecord(body.emoji) ? body.emoji : {};
        return { output: { count: Object.keys(emoji).length, emoji } };
      },
    },
  },
});
