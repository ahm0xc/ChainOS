---
title: Slack
description: Send and manage messages, react, pin, manage channels, users, files, modals, reminders, and react to Slack events.
---

The Slack plugin connects to Slack either as a full Slack app (Bot or User OAuth token plus optional Signing Secret) or through an Incoming Webhook.

## Install

| Install                    | Field                         | Where to find it                                                                                       |
| -------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Slack app**              | **Bot or user OAuth token**   | In `api.slack.com/apps`, open **OAuth & Permissions** and copy your Bot User OAuth Token (`xoxb-...`). |
|                            | **Signing secret** (optional) | Under **Basic Information → App Credentials**, copy the Signing Secret if you use Slack triggers.      |
| **Slack incoming webhook** | **Webhook URL**               | Turn on **Incoming Webhooks** in your Slack app, add one to a channel, and copy the URL.               |

## Triggers

Publish and turn on the workflow before pasting its **Production URL** into Slack, so Slack's verification challenge and requests succeed.

### Slack Event

Starts a workflow from the Slack Events API (`message`, `app_mention`, `reaction_added`, `channel_created`, `member_joined_channel`, `file_shared`, and more).

- Point your Slack app's **Event Subscriptions → Request URL** to the trigger's **Production URL**. ChainOS verifies `X-Slack-Signature` and answers `url_verification` challenges automatically.
- **Ignore bot messages** is on by default and checks both top-level `bot_id` and nested `message.bot_id` (such as link unfurl edits).
- **Message subtypes** defaults to filtering out `message_changed`, `message_deleted`, and channel system notices while keeping regular messages, `file_share`, `thread_broadcast`, and `me_message`.
- **Slack retries** delivers retries by default, or can skip `http_timeout` retries or all retries. An event Slack sends again with the same `eventId` within a day never starts a second run.

### Slash Command

Starts a workflow when someone runs a Slack slash command such as `/deploy`.

- Point your Slack app's **Slash Commands** Request URL to the trigger's **Production URL**.
- Replies `200 OK` immediately (with optional ephemeral **Immediate reply text**), and gives you `responseUrl` and `triggerId` for follow-up replies or modals.

### Interactive Payload

Starts a workflow when a user clicks a Block Kit button, chooses from a select menu, submits a modal, or triggers a shortcut.

- Point your Slack app's **Interactivity & Shortcuts → Request URL** to the trigger's **Production URL**.
- Exposes `type`, `actionId`, `blockId`, `value`, `values`, `callbackId`, `viewId`, `triggerId`, and `responseUrl` (including `response_urls` on `view_submission`). Acks immediately with an empty `200`, so modal submissions close automatically.
- Note that `triggerId` expires 3 seconds after the command or interaction; keep workflows short if opening a modal.

## Actions

### Messages, replies & modals

| Node                         | Install | What it does                                                             | Required scope                                              |
| ---------------------------- | ------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| **Send Webhook Message**     | Webhook | Posts text, blocks, or attachments to an incoming webhook channel.       | Incoming webhook                                            |
| **Respond to Response URL**  | App     | Sends a public or ephemeral follow-up to a slash command or interaction. | None (uses `responseUrl`)                                   |
| **Send Message**             | App     | Posts a message or thread reply to a channel (accepts ID or `#name`).    | `chat:write` (+ `chat:write.customize`)                     |
| **Send Direct Message**      | App     | Opens a 1:1 or group DM by user ID or email and posts a message.         | `im:write` / `mpim:write`, `chat:write`, `users:read.email` |
| **Send Ephemeral Message**   | App     | Sends a private temporary message visible only to one user.              | `chat:write`                                                |
| **Update Message**           | App     | Edits an existing message by timestamp or Slack message link.            | `chat:write`                                                |
| **Delete Message**           | App     | Deletes a message by timestamp or Slack message link.                    | `chat:write`                                                |
| **Get Permalink**            | App     | Gets a permanent link for a message.                                     | None (`channels:read` if resolving `#name`)                 |
| **Schedule Message**         | App     | Schedules a message for a future Unix timestamp or ISO date/time.        | `chat:write`                                                |
| **List Scheduled Messages**  | App     | Lists pending scheduled messages.                                        | `chat:write`                                                |
| **Delete Scheduled Message** | App     | Cancels a scheduled message.                                             | `chat:write`                                                |
| **Open or Update Modal**     | App     | Opens, pushes, or updates a modal view (`views.open`/`push`/`update`).   | Bot token + `triggerId` or `viewId`                         |

### Reactions, pins & bookmarks

| Node                | What it does                               | Required scope    |
| ------------------- | ------------------------------------------ | ----------------- |
| **Add Reaction**    | Adds an emoji reaction to a message.       | `reactions:write` |
| **Remove Reaction** | Removes an emoji reaction from a message.  | `reactions:write` |
| **Get Reactions**   | Lists reactions and users on a message.    | `reactions:read`  |
| **Pin Message**     | Pins a message to a channel.               | `pins:write`      |
| **Unpin Message**   | Unpins a message from a channel.           | `pins:write`      |
| **List Pins**       | Lists pinned items in a channel.           | `pins:read`       |
| **Add Bookmark**    | Adds a link bookmark to a channel.         | `bookmarks:write` |
| **Edit Bookmark**   | Updates a bookmark's title, URL, or emoji. | `bookmarks:write` |
| **List Bookmarks**  | Lists bookmarks in a channel.              | `bookmarks:read`  |
| **Remove Bookmark** | Removes a bookmark from a channel.         | `bookmarks:write` |

### Channels, users, files, search & reminders

| Node                             | What it does                                                                 | Required scope                            |
| -------------------------------- | ---------------------------------------------------------------------------- | ----------------------------------------- |
| **List Channels**                | Lists public, private, or DM channels.                                       | `channels:read`, `groups:read`, `im:read` |
| **List User Channels**           | Lists channels a user or bot belongs to (`users.conversations`).             | `channels:read`, `groups:read`            |
| **Get Channel**                  | Reads channel metadata and member count.                                     | `channels:read` / `groups:read`           |
| **Get Channel History**          | Reads messages from a channel, optionally bounded by timestamps.             | `channels:history` / `groups:history`     |
| **Get Thread Replies**           | Reads a thread parent and its replies.                                       | `channels:history` / `groups:history`     |
| **Create Channel**               | Creates a public or private channel.                                         | `channels:manage` / `groups:write`        |
| **Rename Channel**               | Renames a channel.                                                           | `channels:manage` / `groups:write`        |
| **Set Channel Topic**            | Sets the channel topic.                                                      | `channels:manage` / `groups:write`        |
| **Set Channel Purpose**          | Sets the channel purpose.                                                    | `channels:manage` / `groups:write`        |
| **Archive or Unarchive Channel** | Archives or unarchives a channel (unarchiving generally needs a user token). | `channels:manage` / `groups:write`        |
| **Join Channel**                 | Joins an existing public channel as the bot.                                 | `channels:join`                           |
| **Leave Channel**                | Removes the bot or user from a channel.                                      | `channels:manage` / `groups:write`        |
| **Invite to Channel**            | Invites users (by ID or email) to a channel.                                 | `channels:manage` / `groups:write`        |
| **Remove User from Channel**     | Removes a user from a channel.                                               | `channels:manage` / `groups:write`        |
| **List Channel Members**         | Lists member user IDs in a channel.                                          | `channels:read` / `groups:read`           |
| **Get User**                     | Looks up a user by ID or email address.                                      | `users:read`, `users:read.email`          |
| **List Users**                   | Lists workspace members, optionally including bots or deactivated accounts.  | `users:read`                              |
| **Get User Presence**            | Checks whether a user is `active` or `away`.                                 | `users:read`                              |
| **Set User Status**              | Sets a user's status text, emoji, and expiration (requires `xoxp-` token).   | `users.profile:write` (`xoxp-`)           |
| **List User Groups**             | Lists workspace user groups.                                                 | `usergroups:read`                         |
| **Manage User Group**            | Creates, updates, enables, or disables a user group.                         | `usergroups:write`                        |
| **Update User Group Members**    | Replaces the member list of a user group.                                    | `usergroups:write`                        |
| **Upload File**                  | Uploads a file value or text to Slack via `files.getUploadURLExternal`.      | `files:write`                             |
| **List Files**                   | Lists files uploaded to Slack.                                               | `files:read`                              |
| **Get File Info**                | Reads metadata for a Slack file.                                             | `files:read`                              |
| **Download File**                | Downloads a Slack file into a workflow file value.                           | `files:read`                              |
| **Delete File**                  | Deletes a file from Slack.                                                   | `files:write`                             |
| **Search Messages**              | Searches messages across Slack (requires `xoxp-` user token).                | `search:read` (`xoxp-`)                   |
| **Search Files**                 | Searches files across Slack (requires `xoxp-` user token).                   | `search:read` (`xoxp-`)                   |
| **Add Reminder**                 | Creates a reminder (requires `xoxp-` user token).                            | `reminders:write` (`xoxp-`)               |
| **Complete Reminder**            | Marks a reminder complete (requires `xoxp-` user token).                     | `reminders:write` (`xoxp-`)               |
| **List Reminders**               | Lists reminders for the token user (requires `xoxp-` user token).            | `reminders:read` (`xoxp-`)                |
| **Delete Reminder**              | Deletes a reminder (requires `xoxp-` user token).                            | `reminders:write` (`xoxp-`)               |
| **Get Workspace Info**           | Reads workspace ID, name, domain, and icon URL.                              | `team:read`                               |
| **List Custom Emoji**            | Lists custom emoji in the workspace.                                         | `emoji:read`                              |

## Good to know

- Channel fields accept a channel ID (`C0123456789`), a Slack link, a user ID (`U...` for direct messages in **Send Message**), or a channel name like `#general`.
- Message timestamp fields accept either a Slack `ts` (`1700000000.123456`) or a Slack message permalink URL.
- A date or time without a time zone, such as `2026-01-15 09:30`, is read as UTC.
- **Upload File** takes files up to the server's request limit of 5 MB, and refuses larger ones before anything is sent to Slack.
- **Search Messages**, **Search Files**, **Set User Status**, **Unarchive Channel**, and **Reminders** require a Slack User OAuth Token (`xoxp-...`).
