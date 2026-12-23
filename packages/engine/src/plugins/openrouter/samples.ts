import type { JsonValue } from "../../graph.ts";
import { exampleOfShape, out } from "../output.ts";
import type { ChatConfig } from "./chat.ts";
import { chatOutput } from "./outputs.ts";

const chatAnswer = {
  text: "Thanks for reaching out! Your refund for order #10482 was issued today and should reach your card within 5 to 10 business days.",
  json: null,
  model: "openai/gpt-5",
  finishReason: "stop",
  id: "gen-1767789127-Xq3vN8pLr2TfYc5HkW1d",
  reasoning: null,
  usage: { promptTokens: 412, completionTokens: 96, totalTokens: 508, cost: 0.001475 },
} satisfies JsonValue;

function chatSample(config: Pick<ChatConfig, "outputFormat" | "jsonSchema">): JsonValue {
  if (config.outputFormat === "text") return chatAnswer;
  const json = exampleOfShape(chatOutput(config).fields?.json ?? out.unknown());
  return { ...chatAnswer, text: JSON.stringify(json), json };
}

const dimensions = 1536;

const embedding = Array.from({ length: dimensions }, (_, index) =>
  Number((Math.sin((index + 1) * 12.9898) * 0.05).toFixed(7)),
);

export const openrouterSamples = {
  chat: chatSample,
  create_embedding: {
    embeddings: [embedding],
    embedding,
    count: 1,
    dimensions,
    model: "openai/text-embedding-3-small",
    usage: { promptTokens: 8, completionTokens: null, totalTokens: 8, cost: 0.00000016 },
  } satisfies JsonValue,
  list_models: {
    count: 2,
    total: 2,
    models: [
      {
        id: "anthropic/claude-sonnet-4.5",
        name: "Anthropic: Claude Sonnet 4.5",
        contextLength: 1000000,
        inputModalities: ["text", "image", "file"],
        outputModalities: ["text"],
        pricing: { prompt: "0.000003", completion: "0.000015" },
      },
      {
        id: "openai/gpt-5",
        name: "OpenAI: GPT-5",
        contextLength: 400000,
        inputModalities: ["text", "image", "file"],
        outputModalities: ["text"],
        pricing: { prompt: "0.00000125", completion: "0.00001" },
      },
    ],
  } satisfies JsonValue,
  get_key_info: {
    label: "sk-or-v1-b2c...6ed",
    usage: 42.18,
    limit: 100,
    limitRemaining: 57.82,
    isFreeTier: false,
  } satisfies JsonValue,
};
