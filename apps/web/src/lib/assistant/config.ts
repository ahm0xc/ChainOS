import { env } from "~/env";

export type AssistantConfig = { baseUrl: string; apiKey: string; model: string };

export const assistantConfig: AssistantConfig | null =
  env.AI_BASE_URL && env.AI_API_KEY && env.AI_MODEL
    ? { baseUrl: env.AI_BASE_URL.replace(/\/+$/, ""), apiKey: env.AI_API_KEY, model: env.AI_MODEL }
    : null;

export const assistantEnabled = assistantConfig !== null;

export const webSearchApiKey = env.KEENABLE_API_KEY ?? null;

export const conversationRetentionDays = 30;

export const maxMessageChars = 8000;

export const maxStepsPerRequest = 24;

export const maxToolResultChars = 24_000;
