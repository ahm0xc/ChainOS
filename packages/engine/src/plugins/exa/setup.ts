import type { SetupDefinition } from "../setup.ts";

export const exaSetup: SetupDefinition = {
  steps: [
    {
      title: "Copy a key",
      body: "Copy a key, or create a new one for ChainOS.",
      link: { label: "Open your Exa keys", url: "https://dashboard.exa.ai/api-keys" },
    },
    {
      title: "Paste the key",
      body: "Paste it into **API key**. Usage is billed to your Exa account.",
    },
  ],
};
