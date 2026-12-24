import type { SetupDefinition } from "../setup.ts";

export const todoistSetup: SetupDefinition = {
  steps: [
    {
      title: "Copy your API token",
      body: "On the **Developer** tab, copy the **API token**. It can read and change everything in the account, so treat it like a password.",
      link: {
        label: "Open Todoist developer settings",
        url: "https://app.todoist.com/app/settings/integrations/developer",
      },
    },
    { title: "Paste the token", body: "Paste it into **API token**." },
  ],
};

export const todoistAppSetup: SetupDefinition = {
  steps: [
    {
      title: "Create an app",
      body: "Choose **Create a new app** and enter a name such as `ChainOS`. Paste the **Redirect URI** that ChainOS shows into **OAuth redirect URL** and save.",
      link: {
        label: "Open the App Management Console",
        url: "https://app.todoist.com/app/settings/integrations/app-management",
      },
    },
    {
      title: "Connect",
      body: "Paste the app’s **Client ID** and **Client secret** and connect with the account whose events you want.",
    },
    {
      title: "Turn on the webhook",
      body: "Publish the workflow, turn it on and copy the trigger’s **Production URL**. In the Todoist app, open **Webhooks**, paste it into **Webhook callback URL**, tick the events and choose **Activate webhook**.",
    },
  ],
};
