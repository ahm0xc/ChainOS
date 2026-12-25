import type { SetupDefinition } from "../setup.ts";

export const aiAgentSetup: SetupDefinition = {
  steps: [
    {
      title: "Pick a provider",
      body: "Choose the service that runs the model. Any server that speaks the OpenAI API works under **Other OpenAI-compatible server**, with its base URL.",
    },
    {
      title: "Create a key",
      body: "Get one from [OpenAI](https://platform.openai.com/api-keys), [Anthropic](https://console.anthropic.com/settings/keys), [Google AI Studio](https://aistudio.google.com/apikey), [OpenRouter](https://openrouter.ai/settings/keys) or [Groq](https://console.groq.com/keys). Most show it only once. A local server such as Ollama needs none.",
    },
    {
      title: "Paste the key",
      body: "Paste it into **API key**. Leave **Base URL** empty to use the provider's usual address.",
    },
  ],
};
