import type { SetupDefinition } from "../setup.ts";

export const telegramSetup: SetupDefinition = {
  steps: [
    {
      title: "Create a bot",
      body: "In Telegram, open **@BotFather**, send `/newbot`, then choose a name and a username ending in `bot`.",
      link: { label: "Open BotFather", url: "https://t.me/BotFather" },
    },
    {
      title: "Let it read group messages",
      body: "In a group, a bot only sees commands and replies to it. To let it read every message, send `/setprivacy` to BotFather, pick the bot and choose **Disable**, then remove the bot from the group and add it again.",
    },
    {
      title: "Paste the token",
      body: "Copy the token BotFather gave you and paste it into **Bot token**. Anyone with it controls the bot, so keep it private.",
    },
  ],
};
