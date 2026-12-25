import type { InstallValues } from "../contract.ts";

export const providers = [
  { value: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1" },
  { value: "anthropic", label: "Anthropic", baseUrl: "https://api.anthropic.com/v1" },
  {
    value: "google",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
  },
  { value: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" },
  { value: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1" },
  { value: "mistral", label: "Mistral", baseUrl: "https://api.mistral.ai/v1" },
  { value: "ollama", label: "Ollama", baseUrl: "http://localhost:11434/v1" },
  { value: "custom", label: "Other OpenAI-compatible server", baseUrl: "" },
] as const;

export type ProviderId = (typeof providers)[number]["value"];

export const maxTimeoutSeconds = 600;

export function providerOf(values: InstallValues | null | undefined) {
  return providers.find((item) => item.value === values?.provider) ?? providers[0];
}

export function endpointValuesOf(values: InstallValues | null | undefined): InstallValues {
  const provider = providerOf(values);
  const baseUrl = (values?.baseUrl ?? "").trim() || provider.baseUrl;
  if (!baseUrl) {
    throw new Error(`Enter a base URL in the plugin. ${provider.label} has no default one.`);
  }
  return { ...values, baseUrl };
}
