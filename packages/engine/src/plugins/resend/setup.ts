import type { SetupDefinition } from "../setup.ts";

export const resendSetup: SetupDefinition = {
  steps: [
    {
      title: "Create an API key",
      body: "Choose **Create API Key** and enter a name such as `ChainOS`. Pick **Full access** to use every node, or **Sending access** if the key should only send emails.",
      link: { label: "Open Resend API keys", url: "https://resend.com/api-keys" },
    },
    {
      title: "Paste the key",
      body: "Copy the key, which starts with `re_` and is shown only once, and paste it into **API key**.",
    },
    {
      title: "Verify a domain",
      body: "Emails can only be sent from a domain that is verified in Resend. Until then, Resend only lets you send from `onboarding@resend.dev` to your own address.",
      link: { label: "Open Resend domains", url: "https://resend.com/domains" },
    },
  ],
};

export const resendWebhookSetup: SetupDefinition = {
  steps: [
    {
      title: "Copy the trigger’s URL",
      body: "In the workflow, open the **Resend Event** trigger and copy its **Production URL**.",
    },
    {
      title: "Add a webhook in Resend",
      body: "Choose **Add Webhook**, paste the URL into **Endpoint URL**, tick the events to send and choose **Add**.",
      link: { label: "Open Resend webhooks", url: "https://resend.com/webhooks" },
    },
    {
      title: "Copy the signing secret",
      body: "On the webhook’s page, copy the **Signing Secret**. It starts with `whsec_`.",
    },
  ],
};
