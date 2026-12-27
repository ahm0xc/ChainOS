import type { SetupDefinition } from "../setup.ts";

export const sendgridSetup: SetupDefinition = {
  steps: [
    {
      title: "Create an API key",
      body: "Choose **Create API Key** and enter a name such as `ChainOS`. **Full Access** works for every node. For a **Restricted Access** key, turn on **Mail Send**, **Marketing**, **Suppressions**, **Template Engine** and, for the trigger, **Mail Settings** with **Event Notification**. SendGrid shows the key only once.",
      link: { label: "Open SendGrid API keys", url: "https://app.sendgrid.com/settings/api_keys" },
    },
    {
      title: "Verify a sender",
      body: "SendGrid only sends from an address or a domain you have verified under **Sender Authentication**.",
      link: {
        label: "Open Sender Authentication",
        url: "https://app.sendgrid.com/settings/sender_auth",
      },
    },
    {
      title: "Paste the key",
      body: "Paste it into **API key**. Keep **Region** on Global unless the key belongs to an EU subuser.",
    },
  ],
};
