import { out } from "../output.ts";

const channelIdExample = "C0123456789";
const userIdExample = "U0123456789";
const tsExample = "1700000000.123456";
const fileIdExample = "F0123456789";

const reactionShape = out.object({
  name: out.nullable(out.string("The emoji name without colons.", "thumbsup")),
  count: out.number("How many people added this reaction.", 2),
  users: out.list(out.string(), "User IDs who reacted."),
});

const fileFields = {
  id: out.nullable(out.string("The Slack file ID.", fileIdExample)),
  name: out.nullable(out.string("The filename.", "report.pdf")),
  title: out.nullable(out.string("The file title.", "Monthly Report")),
  mimeType: out.nullable(out.string("The MIME type.", "application/pdf")),
  filetype: out.nullable(out.string("Slack file type.", "pdf")),
  size: out.nullable(out.number("File size in bytes.", 24576)),
  userId: out.nullable(out.string("The uploader's user ID.", userIdExample)),
  created: out.nullable(out.number("Unix timestamp when created.", 1700000000)),
  permalink: out.nullable(out.string("Permanent link to the file in Slack.")),
  downloadUrl: out.nullable(out.string("Private download URL.")),
  channels: out.list(out.string(), "Channel IDs where the file is shared."),
  raw: out.record("The full file object returned by Slack."),
};

export const fileInfoOutput = out.object(fileFields, "The Slack file details.");

export const downloadedFileOutput = out.object(
  {
    file: out.file("The downloaded file."),
    info: fileInfoOutput,
  },
  "The downloaded Slack file.",
);

const messageFields = {
  ts: out.nullable(out.string("The message timestamp ID.", tsExample)),
  channelId: out.nullable(out.string("The channel ID.", channelIdExample)),
  threadTs: out.nullable(out.string("The parent thread timestamp, if in a thread.")),
  userId: out.nullable(out.string("The sender's user ID.", userIdExample)),
  botId: out.nullable(out.string("The bot ID if sent by an app.")),
  subtype: out.nullable(out.string("Message subtype, if any.")),
  text: out.string("The message text."),
  replyCount: out.nullable(out.number("Number of thread replies, if available.")),
  reactions: out.list(reactionShape, "Reactions on the message."),
  files: out.list(out.object(fileFields), "Files attached to the message."),
  raw: out.record("The full message object returned by Slack."),
};

export const messageOutput = out.object(messageFields, "The Slack message.");

export const postMessageOutput = out.object(
  {
    ...messageFields,
    ok: out.boolean("Always true when Slack accepted the message."),
  },
  "The message Slack posted.",
);

export const webhookMessageOutput = out.object(
  {
    ok: out.boolean("Always true when Slack accepted the webhook."),
    text: out.string("The message text sent."),
  },
  "Confirmation that the webhook message was sent.",
);

export const ephemeralOutput = out.object(
  {
    ok: out.boolean("Always true when sent."),
    messageTs: out.nullable(out.string("The ephemeral message timestamp.", tsExample)),
    channelId: out.string("The channel ID.", channelIdExample),
    userId: out.string("The recipient user ID.", userIdExample),
  },
  "Confirmation of the ephemeral message.",
);

export const deleteMessageOutput = out.object(
  {
    ok: out.boolean("Always true once deleted."),
    channelId: out.string("The channel ID.", channelIdExample),
    ts: out.string("The deleted message timestamp.", tsExample),
  },
  "Confirmation that the message was deleted.",
);

export const permalinkOutput = out.object(
  {
    channelId: out.string("The channel ID.", channelIdExample),
    ts: out.string("The message timestamp.", tsExample),
    permalink: out.nullable(
      out.string(
        "Permanent link to the message.",
        `https://acme.slack.com/archives/${channelIdExample}/p1700000000123456`,
      ),
    ),
  },
  "The permanent link to the message.",
);

const scheduledMessageFields = {
  id: out.nullable(out.string("The scheduled message ID.", "Q12345678")),
  channelId: out.nullable(out.string("The channel ID.", channelIdExample)),
  postAt: out.nullable(out.number("Unix timestamp when it will be posted.", 1700003600)),
  dateCreated: out.nullable(out.number("Unix timestamp when scheduled.", 1700000000)),
  text: out.nullable(out.string("The scheduled message text.")),
};

export const scheduledMessageOutput = out.object(scheduledMessageFields, "The scheduled message.");

export const scheduledMessagesOutput = out.object(
  {
    count: out.number("Number of scheduled messages returned.", 2),
    hasMore: out.boolean("Whether more scheduled messages exist."),
    items: out.list(out.object(scheduledMessageFields), "The scheduled messages."),
  },
  "Scheduled messages in Slack.",
);

export const deleteScheduledOutput = out.object(
  {
    ok: out.boolean("Always true once cancelled."),
    channelId: out.string("The channel ID.", channelIdExample),
    scheduledMessageId: out.string("The cancelled scheduled message ID.", "Q12345678"),
  },
  "Confirmation that the scheduled message was cancelled.",
);

export const reactionAckOutput = out.object(
  {
    ok: out.boolean("Always true once updated."),
    channelId: out.string("The channel ID.", channelIdExample),
    ts: out.string("The message timestamp.", tsExample),
    emoji: out.string("The emoji name.", "thumbsup"),
  },
  "Confirmation of the reaction change.",
);

export const reactionsOutput = out.object(
  {
    channelId: out.string("The channel ID.", channelIdExample),
    ts: out.string("The message timestamp.", tsExample),
    reactions: out.list(reactionShape, "Reactions on the message."),
  },
  "Reactions on the message.",
);

export const pinAckOutput = out.object(
  {
    ok: out.boolean("Always true once updated."),
    channelId: out.string("The channel ID.", channelIdExample),
    ts: out.string("The message timestamp.", tsExample),
  },
  "Confirmation of the pin change.",
);

export const pinsOutput = out.object(
  {
    channelId: out.string("The channel ID.", channelIdExample),
    count: out.number("How many pinned items were returned.", 1),
    items: out.list(
      out.object({
        type: out.nullable(out.string("Item type, such as message.", "message")),
        channelId: out.nullable(out.string("Channel ID.", channelIdExample)),
        created: out.nullable(out.number("Unix timestamp when pinned.")),
        createdBy: out.nullable(out.string("User ID who pinned it.")),
        message: out.nullable(messageOutput),
      }),
      "The pinned items.",
    ),
  },
  "Pinned items in the channel.",
);

const bookmarkFields = {
  id: out.nullable(out.string("Bookmark ID.", "Bk01234567")),
  channelId: out.nullable(out.string("Channel ID.", channelIdExample)),
  title: out.nullable(out.string("Bookmark title.", "Runbook")),
  type: out.nullable(out.string("Bookmark type.", "link")),
  link: out.nullable(out.string("Bookmark URL.", "https://example.com/runbook")),
  emoji: out.nullable(out.string("Bookmark emoji.", ":book:")),
  dateCreated: out.nullable(out.number("Unix timestamp when created.")),
  dateUpdated: out.nullable(out.number("Unix timestamp when updated.")),
};

export const bookmarkOutput = out.object(bookmarkFields, "The Slack bookmark.");

export const bookmarksOutput = out.object(
  {
    channelId: out.string("The channel ID.", channelIdExample),
    count: out.number("How many bookmarks were returned.", 2),
    items: out.list(out.object(bookmarkFields), "The bookmarks in the channel."),
  },
  "Bookmarks in the channel.",
);

export const deleteBookmarkOutput = out.object(
  {
    ok: out.boolean("Always true once removed."),
    channelId: out.string("The channel ID.", channelIdExample),
    bookmarkId: out.string("The removed bookmark ID.", "Bk01234567"),
  },
  "Confirmation that the bookmark was removed.",
);

const channelFields = {
  id: out.nullable(out.string("The channel ID.", channelIdExample)),
  name: out.nullable(out.string("The channel name.", "general")),
  isChannel: out.boolean("Whether it is a public channel."),
  isPrivate: out.boolean("Whether it is a private channel."),
  isIm: out.boolean("Whether it is a 1:1 direct message."),
  isMpim: out.boolean("Whether it is a group direct message."),
  isArchived: out.boolean("Whether the channel is archived."),
  isMember: out.nullable(out.boolean("Whether the bot is a member of the channel.")),
  topic: out.nullable(out.string("The channel topic.")),
  purpose: out.nullable(out.string("The channel purpose/description.")),
  numMembers: out.nullable(out.number("Number of members in the channel.")),
  created: out.nullable(out.number("Unix timestamp when created.")),
  creator: out.nullable(out.string("User ID of the creator.")),
  raw: out.record("The full channel object returned by Slack."),
};

export const channelOutput = out.object(channelFields, "The Slack channel.");

export const channelsOutput = out.object(
  {
    count: out.number("Number of channels returned.", 10),
    hasMore: out.boolean("Whether more channels exist."),
    items: out.list(out.object(channelFields), "The channels."),
  },
  "Channels in the Slack workspace.",
);

export const messagesListOutput = out.object(
  {
    channelId: out.string("The channel ID.", channelIdExample),
    count: out.number("Number of messages returned.", 20),
    hasMore: out.boolean("Whether more messages exist."),
    items: out.list(messageOutput, "The messages."),
  },
  "Messages from the channel or thread.",
);

export const channelMembersOutput = out.object(
  {
    channelId: out.string("The channel ID.", channelIdExample),
    count: out.number("Number of member IDs returned.", 5),
    hasMore: out.boolean("Whether more members exist."),
    members: out.list(out.string(), "User IDs of the channel members."),
  },
  "Member user IDs of the channel.",
);

export const channelMemberChangeOutput = out.object(
  {
    ok: out.boolean("Always true once completed."),
    channelId: out.string("The channel ID.", channelIdExample),
    userIds: out.list(out.string(), "The affected user IDs."),
  },
  "Confirmation of channel membership update.",
);

const userFields = {
  id: out.nullable(out.string("The user ID.", userIdExample)),
  name: out.nullable(out.string("The username handle.", "ada")),
  realName: out.nullable(out.string("Full name.", "Ada Lovelace")),
  displayName: out.nullable(out.string("Display name.", "Ada")),
  email: out.nullable(
    out.string("Email address, if users:read.email is granted.", "ada@example.com"),
  ),
  title: out.nullable(out.string("Job title.")),
  statusText: out.nullable(out.string("Current status text.")),
  statusEmoji: out.nullable(out.string("Current status emoji.")),
  avatarUrl: out.nullable(out.string("Profile picture URL.")),
  isBot: out.boolean("Whether the user is a bot."),
  isAdmin: out.boolean("Whether the user is a workspace admin."),
  isOwner: out.boolean("Whether the user is a workspace owner."),
  deleted: out.boolean("Whether the account is deactivated."),
  timezone: out.nullable(out.string("IANA time zone name.", "America/Los_Angeles")),
  raw: out.record("The full user object returned by Slack."),
};

export const userOutput = out.object(userFields, "The Slack user.");

export const usersOutput = out.object(
  {
    count: out.number("Number of users returned.", 15),
    hasMore: out.boolean("Whether more users exist."),
    items: out.list(out.object(userFields), "The workspace users."),
  },
  "Users in the Slack workspace.",
);

export const statusOutput = out.object(
  {
    ok: out.boolean("Always true once updated."),
    statusText: out.string("The updated status text."),
    statusEmoji: out.string("The updated status emoji."),
    statusExpiration: out.number("Unix timestamp when the status clears (0 if never).", 0),
  },
  "The updated Slack status.",
);

const usergroupFields = {
  id: out.nullable(out.string("User group ID.", "S01234567")),
  name: out.nullable(out.string("User group display name.", "On-Call")),
  handle: out.nullable(out.string("Mention handle without @.", "oncall")),
  description: out.nullable(out.string("Description of the user group.")),
  isExternal: out.boolean("Whether it is an external user group."),
  userCount: out.nullable(out.number("Number of members.")),
  users: out.list(out.string(), "User IDs in the user group."),
};

export const usergroupOutput = out.object(usergroupFields, "The updated Slack user group.");

export const usergroupsOutput = out.object(
  {
    count: out.number("Number of user groups returned.", 3),
    items: out.list(out.object(usergroupFields), "The user groups."),
  },
  "User groups in the Slack workspace.",
);

export const deleteFileOutput = out.object(
  {
    ok: out.boolean("Always true once deleted."),
    fileId: out.string("The deleted file ID.", fileIdExample),
  },
  "Confirmation that the file was deleted.",
);

export const searchMessagesOutput = out.object(
  {
    query: out.string("The search query."),
    total: out.number("Total matching messages.", 14),
    count: out.number("Number of matches returned.", 14),
    items: out.list(
      out.object({
        ts: out.nullable(out.string("Message timestamp.", tsExample)),
        channelId: out.nullable(out.string("Channel ID.", channelIdExample)),
        channelName: out.nullable(out.string("Channel name.", "general")),
        userId: out.nullable(out.string("Sender user ID.", userIdExample)),
        username: out.nullable(out.string("Sender username.")),
        text: out.string("Matched message text."),
        permalink: out.nullable(out.string("Permanent link to the message.")),
      }),
      "The matching messages.",
    ),
  },
  "Matching Slack messages.",
);

const reminderFields = {
  id: out.nullable(out.string("Reminder ID.", "Rm01234567")),
  text: out.nullable(out.string("Reminder text.", "Check deploy status")),
  userId: out.nullable(out.string("User ID to remind.", userIdExample)),
  creatorId: out.nullable(out.string("Creator user ID.", userIdExample)),
  time: out.nullable(out.number("Unix timestamp when it fires.", 1700003600)),
  completeTs: out.nullable(out.number("Unix timestamp when completed.")),
  recurring: out.boolean("Whether it repeats."),
};

export const reminderOutput = out.object(reminderFields, "The Slack reminder.");

export const remindersOutput = out.object(
  {
    count: out.number("Number of reminders returned.", 2),
    items: out.list(out.object(reminderFields), "The reminders."),
  },
  "Reminders for the user.",
);

export const deleteReminderOutput = out.object(
  {
    ok: out.boolean("Always true once deleted."),
    reminderId: out.string("The deleted reminder ID.", "Rm01234567"),
  },
  "Confirmation that the reminder was deleted.",
);

export const slackEventOutput = out.object(
  {
    event: out.nullable(
      out.string("The Slack event type, such as message or app_mention.", "message"),
    ),
    eventId: out.nullable(out.string("Unique Slack event ID for deduplication.", "Ev01234567")),
    eventTime: out.nullable(out.number("Unix timestamp when the event occurred.", 1700000000)),
    teamId: out.nullable(out.string("The workspace team ID.", "T01234567")),
    channelId: out.nullable(
      out.string("The channel ID associated with the event, if any.", channelIdExample),
    ),
    userId: out.nullable(
      out.string("The user ID associated with the event, if any.", userIdExample),
    ),
    text: out.nullable(out.string("The message text, if the event carries one.")),
    ts: out.nullable(out.string("The message or event timestamp.", tsExample)),
    threadTs: out.nullable(out.string("The parent thread timestamp, if in a thread.")),
    subtype: out.nullable(out.string("The event subtype, such as message_changed, if any.")),
    reaction: out.nullable(out.string("The emoji name for reaction events.")),
    itemUserId: out.nullable(out.string("The author user ID of the reacted item.")),
    isBot: out.boolean("Whether the event came from a bot message."),
    retryNum: out.nullable(out.number("Slack retry attempt number if this delivery is a retry.")),
    retryReason: out.nullable(out.string("Slack retry reason header, if any.")),
    data: out.record("The inner Slack event object."),
    payload: out.record("The full Slack Events API envelope."),
  },
  "The Slack Events API payload that started the workflow.",
);

export const slashCommandOutput = out.object(
  {
    command: out.nullable(out.string("The slash command that was invoked.", "/deploy")),
    text: out.string("The arguments typed after the command.", "production"),
    userId: out.nullable(out.string("The user ID who ran the command.", userIdExample)),
    userName: out.nullable(out.string("The username who ran the command.", "ada")),
    channelId: out.nullable(out.string("The channel ID where it was run.", channelIdExample)),
    channelName: out.nullable(out.string("The channel name where it was run.", "ops")),
    teamId: out.nullable(out.string("The workspace team ID.", "T01234567")),
    teamDomain: out.nullable(out.string("The workspace domain.", "acme")),
    enterpriseId: out.nullable(out.string("The Enterprise Grid ID, if any.")),
    triggerId: out.nullable(out.string("Short-lived trigger ID for modals.")),
    responseUrl: out.nullable(out.string("Delayed response webhook URL (valid for 30 minutes).")),
    payload: out.record("All form fields sent by Slack."),
  },
  "The Slack slash command payload that started the workflow.",
);

export const interactionOutput = out.object(
  {
    type: out.nullable(
      out.string(
        "The interaction type: block_actions, view_submission, shortcut, or message_action.",
        "block_actions",
      ),
    ),
    actionId: out.nullable(out.string("The first triggered action_id, if any.")),
    blockId: out.nullable(out.string("The first triggered block_id, if any.")),
    value: out.unknown("The value or selected option of the first action, if any."),
    values: out.record("View state values for modal submissions."),
    callbackId: out.nullable(out.string("The callback_id on a modal or shortcut.")),
    viewId: out.nullable(out.string("The modal view ID, if any.")),
    triggerId: out.nullable(out.string("Short-lived trigger ID for opening or updating modals.")),
    responseUrl: out.nullable(out.string("Response URL for replying to the interaction.")),
    userId: out.nullable(out.string("The acting user's ID.", userIdExample)),
    userName: out.nullable(out.string("The acting user's handle.", "ada")),
    channelId: out.nullable(
      out.string("The channel ID where it happened, if any.", channelIdExample),
    ),
    teamId: out.nullable(out.string("The workspace team ID.", "T01234567")),
    actions: out.list(out.record(), "Every action included in a block_actions payload."),
    view: out.nullable(out.record("The full modal view object, if any.")),
    payload: out.record("The parsed Slack interaction payload."),
  },
  "The Slack interactive payload that started the workflow.",
);

export const responseUrlAckOutput = out.object(
  {
    ok: out.boolean("Always true when Slack accepted the response."),
    responseUrl: out.string("The Slack response URL that was called."),
  },
  "Confirmation that the response URL message was sent.",
);

export const viewOutput = out.object(
  {
    ok: out.boolean("Always true when Slack opened or updated the view."),
    viewId: out.nullable(out.string("The modal view ID.", "V0123456789")),
    externalId: out.nullable(out.string("The view's external_id, if set.")),
    hash: out.nullable(out.string("The view hash for optimistic updates.")),
    view: out.record("The full Slack view object."),
  },
  "The Slack modal view.",
);

export const leaveChannelOutput = out.object(
  {
    ok: out.boolean("Always true once the bot left the channel."),
    channelId: out.string("The channel ID.", channelIdExample),
  },
  "Confirmation that the bot left the channel.",
);

export const filesListOutput = out.object(
  {
    count: out.number("Number of files returned.", 10),
    total: out.number("Total matching files.", 25),
    hasMore: out.boolean("Whether more files exist."),
    items: out.list(fileInfoOutput, "The Slack files."),
  },
  "Files in the Slack workspace.",
);

export const searchFilesOutput = out.object(
  {
    query: out.string("The search query."),
    total: out.number("Total matching files.", 5),
    count: out.number("Number of matches returned.", 5),
    items: out.list(fileInfoOutput, "The matching Slack files."),
  },
  "Matching Slack files.",
);

export const presenceOutput = out.object(
  {
    userId: out.string("The user ID.", userIdExample),
    presence: out.nullable(out.string("active or away.", "active")),
    online: out.nullable(out.boolean("Whether the user has an active connection.")),
    autoAway: out.nullable(out.boolean("Whether Slack marked the user away automatically.")),
    manualAway: out.nullable(out.boolean("Whether the user set themselves away.")),
    connectionCount: out.nullable(out.number("Number of active client connections.", 1)),
    lastActivity: out.nullable(out.number("Unix timestamp of last activity.")),
  },
  "The user's Slack presence.",
);

export const teamOutput = out.object(
  {
    id: out.nullable(out.string("The workspace team ID.", "T01234567")),
    name: out.nullable(out.string("The workspace name.", "Acme")),
    domain: out.nullable(out.string("The workspace Slack subdomain.", "acme")),
    emailDomain: out.nullable(out.string("Allowed email domain, if configured.")),
    iconUrl: out.nullable(out.string("Workspace icon URL.")),
    enterpriseId: out.nullable(out.string("Enterprise Grid ID, if any.")),
    enterpriseName: out.nullable(out.string("Enterprise Grid name, if any.")),
  },
  "Slack workspace details.",
);

export const emojiListOutput = out.object(
  {
    count: out.number("Number of custom emoji returned.", 12),
    emoji: out.record("Map of emoji name to image URL or alias."),
  },
  "Custom emoji in the Slack workspace.",
);
