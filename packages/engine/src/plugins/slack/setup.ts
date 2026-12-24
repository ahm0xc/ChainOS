import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { scopes } from "../setup.ts";
import type { SetupDefinition, SetupPermission } from "../setup.ts";

type Config = Record<string, JsonValue> | null;

const userTokenSuffix = " (user token)";

const channelIdOrLink = /^(?:[CDGUW][A-Z0-9]{6,}|https?:\/\/\S+)$/;

const lookUpChannel = scopes("channels:read", "groups:read");
const lookUpUser = scopes("users:read", "users:read.email");
const manageChannel = scopes("channels:manage", "groups:write");
const readHistory = scopes("channels:history", "groups:history");

const eventScopes: Record<string, SetupPermission[]> = {
  messages: scopes("channels:history", "groups:history", "im:history", "mpim:history"),
  app_mentions: scopes("app_mentions:read"),
  reactions: scopes("reactions:read"),
  channels: scopes("channels:read"),
  members: scopes("channels:read", "groups:read", "users:read"),
  files: scopes("files:read"),
};

function onChannel(...needed: SetupPermission[]) {
  return (config: Config) =>
    config && channelIdOrLink.test(textOf(config.channel ?? "").trim())
      ? needed
      : [...needed, ...lookUpChannel];
}

function asUser(...names: string[]) {
  return names.map((name) => ({ name: `${name}${userTokenSuffix}` }));
}

function eventPermissionsOf(config: Config) {
  const events = textOf(config?.events ?? "all");
  if (events === "custom") return [];
  return eventScopes[events] ?? Object.values(eventScopes).flat();
}

function newAppUrlOf(bot: string[], user: string[]) {
  const manifest = {
    display_information: { name: "ChainOS" },
    ...(bot.length > 0
      ? { features: { bot_user: { display_name: "ChainOS", always_online: false } } }
      : {}),
    oauth_config: {
      scopes: { ...(bot.length > 0 ? { bot } : {}), ...(user.length > 0 ? { user } : {}) },
    },
    settings: {
      org_deploy_enabled: false,
      socket_mode_enabled: false,
      token_rotation_enabled: false,
    },
  };
  const url = new URL("https://api.slack.com/apps");
  url.searchParams.set("new_app", "1");
  url.searchParams.set("manifest_json", JSON.stringify(manifest));
  return url.toString();
}

function appUrlOf(permissions: SetupPermission[]) {
  const user = permissions
    .filter(({ name }) => name.endsWith(userTokenSuffix))
    .map(({ name }) => name.slice(0, -userTokenSuffix.length));
  const bot = permissions
    .filter(({ name }) => !name.endsWith(userTokenSuffix))
    .map(({ name }) => name);
  return newAppUrlOf(bot.length + user.length > 0 ? bot : ["chat:write"], user);
}

const write = scopes("chat:write");

export const slackSetup: SetupDefinition = {
  nodes: {
    event: eventPermissionsOf,
    slash_command: [],
    interaction: [],
    respond_to_command: [],
    send_message: onChannel(...write),
    send_direct_message: [...write, ...scopes("im:write", "mpim:write"), ...lookUpUser],
    send_ephemeral_message: onChannel(...write, ...lookUpUser),
    update_message: onChannel(...write),
    delete_message: onChannel(...write),
    get_permalink: onChannel(),
    schedule_message: onChannel(...write),
    list_scheduled_messages: onChannel(...write),
    delete_scheduled_message: onChannel(...write),
    open_modal: [],
    add_reaction: onChannel(...scopes("reactions:write")),
    remove_reaction: onChannel(...scopes("reactions:write")),
    get_reactions: onChannel(...scopes("reactions:read")),
    pin_message: onChannel(...scopes("pins:write")),
    unpin_message: onChannel(...scopes("pins:write")),
    list_pins: onChannel(...scopes("pins:read")),
    add_bookmark: onChannel(...scopes("bookmarks:write")),
    edit_bookmark: onChannel(...scopes("bookmarks:write")),
    list_bookmarks: onChannel(...scopes("bookmarks:read")),
    remove_bookmark: onChannel(...scopes("bookmarks:write")),
    list_channels: scopes("channels:read", "groups:read", "im:read", "mpim:read"),
    list_user_conversations: lookUpChannel,
    get_channel: lookUpChannel,
    get_channel_history: onChannel(...readHistory),
    get_thread_replies: onChannel(...readHistory),
    create_channel: manageChannel,
    rename_channel: onChannel(...manageChannel),
    set_channel_topic: onChannel(...manageChannel),
    set_channel_purpose: onChannel(...manageChannel),
    archive_channel: onChannel(...manageChannel),
    join_channel: onChannel(...scopes("channels:join")),
    leave_channel: onChannel(...manageChannel),
    invite_to_channel: onChannel(...manageChannel, ...lookUpUser),
    kick_from_channel: onChannel(...manageChannel, ...lookUpUser),
    list_channel_members: lookUpChannel,
    get_user: lookUpUser,
    list_users: scopes("users:read"),
    get_user_presence: scopes("users:read"),
    set_user_status: asUser("users.profile:write"),
    list_usergroups: scopes("usergroups:read"),
    manage_usergroup: scopes("usergroups:write"),
    update_usergroup_members: scopes("usergroups:write"),
    upload_file: onChannel(...scopes("files:write")),
    list_files: onChannel(...scopes("files:read")),
    get_file_info: scopes("files:read"),
    download_file: scopes("files:read"),
    delete_file: scopes("files:write"),
    search_messages: asUser("search:read"),
    search_files: asUser("search:read"),
    add_reminder: asUser("reminders:write"),
    complete_reminder: asUser("reminders:write"),
    list_reminders: asUser("reminders:read"),
    delete_reminder: asUser("reminders:write"),
    get_team_info: scopes("team:read"),
    list_emoji: scopes("emoji:read"),
  },
  steps: (permissions) => [
    {
      title: "Create a Slack app",
      body: "The link opens Slack with the app’s name and the scopes below filled in. Pick your workspace, then choose **Next** and **Create**.",
      link: { label: "Create the app on Slack", url: appUrlOf(permissions) },
    },
    {
      title: "Check the scopes",
      body: "They are listed under **OAuth & Permissions**. If you add a scope later, reinstall the app.",
      showsPermissions: true,
    },
    {
      title: "Install it and copy the token",
      body: "Choose **Install to Workspace** and allow it. Copy the **Bot User OAuth Token**, which starts with `xoxb-`. Nodes marked as needing a user token use the **User OAuth Token** instead, which starts with `xoxp-`.",
    },
    {
      title: "Invite the app to your channels",
      body: "In Slack, open each channel the workflow uses and send `/invite @ChainOS`. Without that, posting fails with `not_in_channel`.",
    },
    {
      title: "Only for Slack triggers",
      body: "Copy the **Signing Secret** from **Basic Information** into **Signing secret**. After you publish the workflow and turn it on, paste the trigger’s **Production URL** into **Event Subscriptions**, **Slash Commands** or **Interactivity** in the Slack app.",
    },
  ],
};

export const slackWebhookSetup: SetupDefinition = {
  steps: [
    {
      title: "Create a Slack app",
      body: "The link opens Slack with incoming webhooks already allowed. Pick your workspace, then choose **Next** and **Create**.",
      link: { label: "Create the app on Slack", url: newAppUrlOf(["incoming-webhook"], []) },
    },
    {
      title: "Pick a channel",
      body: "Open **Incoming Webhooks**, check that it is on, choose **Add New Webhook to Workspace** and pick the channel that should get the messages.",
    },
    {
      title: "Copy the URL",
      body: "It starts with `https://hooks.slack.com/services/`. Anyone with it can post to the channel, so keep it private.",
    },
  ],
};
