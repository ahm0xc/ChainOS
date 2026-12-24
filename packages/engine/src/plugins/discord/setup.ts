import type { SetupDefinition } from "../setup.ts";

export const discordWebhookSetup: SetupDefinition = {
  steps: [
    {
      title: "Open the channel’s webhooks",
      body: "In Discord, hover the channel that should get the messages and choose the gear icon (**Edit Channel**), then **Integrations**, then **Webhooks**. You need the **Manage Webhooks** permission on the server.",
      link: { label: "Open Discord", url: "https://discord.com/channels/@me" },
    },
    {
      title: "Create a webhook",
      body: "Choose **New Webhook**, open it to give it a name, then choose **Copy Webhook URL**.",
    },
    {
      title: "Paste the URL",
      body: "It starts with `https://discord.com/api/webhooks/`. Anyone with it can post to the channel, so keep it private.",
    },
  ],
};

export const discordBotSetup: SetupDefinition = {
  steps: [
    {
      title: "Create an application",
      body: "Choose **New Application**, give it a name and choose **Create**.",
      link: {
        label: "Open the Developer Portal",
        url: "https://discord.com/developers/applications",
      },
    },
    {
      title: "Copy the bot token",
      body: "In the sidebar, choose **Bot**, then **Reset Token**, and copy the token. Discord shows it only once.",
    },
    {
      title: "Invite the bot to your server",
      body: "In the sidebar, choose **OAuth2**. Under **OAuth2 URL Generator**, tick the **bot** scope, then **View Channels** and **Send Messages**. Open the **Generated URL**, pick your server and choose **Authorize**.",
    },
    {
      title: "Paste the token",
      body: "Paste it into **Bot token**. The bot also needs access to each channel it posts in.",
    },
  ],
};
