import type { SetupDefinition } from "../setup.ts";

export const elevenlabsSetup: SetupDefinition = {
  steps: [
    {
      title: "Create a key",
      body: "Choose **Create API Key** and enter a name such as `ChainOS`. Set a credit limit, and switch every endpoint your workflows do not use to **No Access**.",
      link: {
        label: "Open your ElevenLabs keys",
        url: "https://elevenlabs.io/app/settings/api-keys",
      },
    },
    {
      title: "Paste the key",
      body: "It starts with `sk_` and ElevenLabs shows it only once. Usage is billed to your ElevenLabs credits.",
    },
  ],
};
