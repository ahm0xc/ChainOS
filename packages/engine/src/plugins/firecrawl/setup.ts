import type { SetupDefinition } from "../setup.ts";

export const firecrawlSetup: SetupDefinition = {
  steps: [
    {
      title: "Copy a key",
      body: "Copy your key, or choose **Create** to make a new one for ChainOS.",
      link: { label: "Open your Firecrawl keys", url: "https://www.firecrawl.dev/app/api-keys" },
    },
    {
      title: "Paste the key",
      body: "It starts with `fc-`. Usage is billed to your Firecrawl credits.",
    },
  ],
};
