import type { SetupDefinition } from "../setup.ts";

export const openaiCompatibleSetup: SetupDefinition = {
  steps: [
    {
      title: "Enter the base URL",
      body: "It usually ends in `/v1`. OpenAI is `https://api.openai.com/v1`, Groq is `https://api.groq.com/openai/v1` and Ollama is `http://localhost:11434/v1`.",
    },
    {
      title: "Create a key",
      body: "Hosted services need one, for example from [OpenAI](https://platform.openai.com/api-keys), [Groq](https://console.groq.com/keys) or [Together](https://api.together.ai/settings/api-keys). Most show it only once. A local server such as Ollama needs none.",
    },
    {
      title: "Paste the key",
      body: "Paste it into **API key**. Leave **Extra headers** empty unless a gateway asks for more than a key.",
    },
  ],
};
