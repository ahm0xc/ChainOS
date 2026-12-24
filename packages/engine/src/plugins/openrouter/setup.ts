import type { SetupDefinition } from "../setup.ts";

export const openrouterSetup: SetupDefinition = {
  steps: [
    {
      title: "Create a key",
      body: "Choose **Create Key** and enter a name such as `ChainOS`. Set a **Credit limit**, so a runaway workflow cannot spend more than that.",
      link: { label: "Open your OpenRouter keys", url: "https://openrouter.ai/settings/keys" },
    },
    {
      title: "Add credits",
      body: "Paid models need credits on your OpenRouter account.",
      link: { label: "Open Credits", url: "https://openrouter.ai/settings/credits" },
    },
    {
      title: "Paste the key",
      body: "It starts with `sk-or-v1-` and OpenRouter shows it only once. Paste it into **API key**. The other fields can stay empty.",
    },
  ],
};
