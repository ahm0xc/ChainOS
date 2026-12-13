---
title: Discord
description: Send messages to Discord channels and members.
---

The Discord plugin posts messages, either through a channel webhook or as a bot.

## Install

| Install             | Field           | Where to find it                                                                      |
| ------------------- | --------------- | ------------------------------------------------------------------------------------- |
| **Discord webhook** | **Webhook URL** | In Discord, open the channel's settings, then Integrations, then Webhooks.            |
| **Discord bot**     | **Bot token**   | In the Discord Developer Portal, create an application, add a bot and copy its token. |

A webhook posts to one channel and takes a minute to set up. A bot can post to any channel of a server it has been invited to, and can message members directly.

## Actions

| Node                     | Install | What it does                         |
| ------------------------ | ------- | ------------------------------------ |
| **Send Webhook Message** | Webhook | Posts to the webhook's channel.      |
| **Send Message**         | Bot     | Posts to a channel as the bot.       |
| **Send Direct Message**  | Bot     | Sends a private message to a member. |

### Fields

| Field            | Used by              | Notes                                            |
| ---------------- | -------------------- | ------------------------------------------------ |
| **Message**      | All                  | Up to 2000 characters.                           |
| **Embeds**       | All                  | A JSON list of up to 10 embeds.                  |
| **Mentions**     | All                  | Who the message is allowed to notify.            |
| **Channel ID**   | Send Message         | The channel to post to.                          |
| **User ID**      | Send Direct Message  | The member to message.                           |
| **Display name** | Send Webhook Message | Overrides the webhook's name for this message.   |
| **Avatar URL**   | Send Webhook Message | Overrides the webhook's avatar for this message. |

A message needs **Message**, **Embeds** or both.

**Mentions** has three options: **Users and roles** (the default), **Users, roles, @everyone and @here**, and **Nobody**.

### Output

```json
{
  "id": "...",
  "channelId": "...",
  "content": "Deploy finished",
  "timestamp": "..."
}
```

## Good to know

- Pass channel and user ids as text, not numbers. Discord ids are too long to survive as numbers.
- To get an id, turn on Developer Mode in Discord, then right-click a channel or member and choose Copy ID.
- A bot can only message a member directly if they share a server.
- When Discord asks a node to slow down, the node waits and tries once more if the wait is 5 seconds or less.
