import type { SetupDefinition } from "../setup.ts";

const dashboard = { label: "Open the Supabase Dashboard", url: "https://supabase.com/dashboard" };

export const supabaseSetup: SetupDefinition = {
  steps: [
    {
      title: "Copy the project URL",
      body: "Open your project and choose **Connect** at the top, or **Project Settings**, then **Data API**. The URL looks like `https://abcdefgh.supabase.co`. A self-hosted `https` URL works too.",
      link: dashboard,
    },
    {
      title: "Copy a secret key",
      body: "Choose **Project Settings**, then **API Keys**. Copy a **secret** key (`sb_secret_...`) or the legacy **service_role** key. It bypasses Row Level Security and can read and change everything, so keep it private.",
    },
  ],
};

export const supabaseWebhookSetup: SetupDefinition = {
  steps: [
    {
      title: "Make up a webhook secret",
      body: "Use a long random string, for example the result of `openssl rand -hex 32`, and paste it below.",
    },
    {
      title: "Copy the trigger’s URL",
      body: "In the workflow, open the **Row Changed** trigger and copy its **Production URL**.",
    },
    {
      title: "Create a Database Webhook",
      body: "In Supabase, choose **Database**, then **Webhooks**, then **Create a new hook**. Pick the table and events, choose **HTTP Request** with the method **POST** and paste the URL.",
      link: dashboard,
    },
    {
      title: "Add the secret header",
      body: "Under **HTTP Headers**, add a header named `x-chainos-secret` with the same secret as its value.",
    },
  ],
};
