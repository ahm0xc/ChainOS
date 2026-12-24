import type { SetupDefinition } from "../setup.ts";

export const tinyfishSetup: SetupDefinition = {
  steps: [
    {
      title: "Create a key",
      body: "Choose **Create API Key** and copy it. TinyFish shows the key only once.",
      link: { label: "Open your TinyFish keys", url: "https://agent.tinyfish.ai/api-keys" },
    },
    {
      title: "Paste the key",
      body: "Paste it into **API key**. Agent runs are billed to your TinyFish wallet.",
    },
  ],
};
