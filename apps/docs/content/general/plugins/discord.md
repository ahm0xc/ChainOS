---
title: Discord
description: Send messages to Discord channels and members.
---

The Discord plugin posts messages, either through a channel webhook or as a bot.

## Set up

A webhook posts to one channel and takes a minute to set up. A bot can post to any channel of a server it has been invited to, and can message members directly.

### Set up a webhook

::steps

:::step{title="Open the channel's webhooks"}
In Discord, hover the channel and choose the gear icon (**Edit Channel**), then **Integrations**, then **Webhooks**. You need the **Manage Webhooks** permission.
:::

:::step{title="Create the webhook"}
Choose **New Webhook**, then open it to name it and set its picture. Choose **Copy Webhook URL**. It starts with `https://discord.com/api/webhooks/`.

::::danger
Anyone with this URL can post to the channel. Keep it secret. To revoke it, delete the webhook in Discord.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Discord**. Keep the **Discord webhook** tab. Paste the URL into **Webhook URL**, choose **Test**, then **Add plugin**.
:::

::

### Set up a bot

::steps

:::step{title="Create an application"}
Open the [Discord Developer Portal](https://discord.com/developers/applications), choose **New Application**, name it and choose **Create**.
:::

:::step{title="Copy the bot token"}
In the sidebar, choose **Bot**, then **Reset Token**, and confirm. Copy the token.

::::danger
Discord shows the token only once. Anyone with it can act as your bot.
::::

:::

:::step{title="Invite the bot to your server"}
In the sidebar, choose **OAuth2**. Under **OAuth2 URL Generator**, tick the **bot** scope, then tick **View Channels** and **Send Messages** under **Bot Permissions**. Open the **Generated URL**, pick your server and choose **Authorize**.

::::note
The bot also needs access to the channel it posts in. Check the channel's permissions if a message is refused.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Discord**. Keep the **Discord bot** tab. Paste the token into **Bot token**, choose **Test**, then **Add plugin**.
:::

::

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

**Mentions** has four options:

- **Users, and roles typed in the message** (the default): users are notified, and so are the roles you wrote into **Message** as `<@&ID>`. A role mention filled in by an expression does not notify anyone.
- **Users and any role**: roles filled in by an expression are notified too.
- **Users, roles, @everyone and @here**
- **Nobody**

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
