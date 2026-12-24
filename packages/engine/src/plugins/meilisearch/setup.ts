import type { SetupDefinition } from "../setup.ts";

export const meilisearchSetup: SetupDefinition = {
  steps: [
    {
      title: "Copy the instance URL",
      body: "In Meilisearch Cloud, open your project to find its URL, such as `https://ms-abc123.meilisearch.io`. For a self-hosted server, use the address ChainOS can reach it at. A `localhost` or private network address only works when your ChainOS server allows private network requests.",
      link: { label: "Open Meilisearch Cloud", url: "https://cloud.meilisearch.com" },
    },
    {
      title: "Copy an API key",
      body: "Copy the **Default Admin API Key**, or create a key with only the actions and indexes your workflows need. Do not use the master key. The Default Search API Key can only search.",
    },
  ],
};
