import type { SetupDefinition } from "../setup.ts";

const dashboard = { label: "Open the Clerk Dashboard", url: "https://dashboard.clerk.com" };

export const clerkSetup: SetupDefinition = {
  steps: [
    {
      title: "Pick the application and instance",
      body: "Use the switcher at the top to choose the **Development** or **Production** instance. Each has its own key.",
      link: dashboard,
    },
    {
      title: "Copy the secret key",
      body: "Choose **Configure**, then **API keys**, and copy the key next to **Secret keys**. It starts with `sk_test_` or `sk_live_` and gives full control of your users, so keep it private.",
    },
  ],
};

export const clerkWebhookSetup: SetupDefinition = {
  steps: [
    {
      title: "Copy the trigger’s URL",
      body: "In the workflow, open the **Clerk Event** trigger and copy its **Production URL**.",
    },
    {
      title: "Add an endpoint in Clerk",
      body: "Choose **Configure**, then **Webhooks**, then **Add Endpoint**. Paste the URL, tick the events to send and choose **Create**.",
      link: dashboard,
    },
    {
      title: "Copy the signing secret",
      body: "On the endpoint’s page, copy the **Signing Secret**. It starts with `whsec_`.",
    },
  ],
};
