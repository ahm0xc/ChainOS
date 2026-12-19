import type { JsonValue } from "../../graph.ts";
import { exampleOfShape, out } from "../output.ts";
import type { ChatConfig } from "./chat.ts";
import { chatOutput } from "./outputs.ts";

const chatAnswer = {
  text: "Thanks for reaching out! Your refund for order #10482 was issued today and should reach your card within 5 to 10 business days.",
  json: null,
  model: "gpt-5-mini-2025-08-07",
  finishReason: "stop",
  id: "chatcmpl-CU7kq2vT9xLmR4pNcW8sYhJd3aFbE",
  reasoning: null,
  usage: { promptTokens: 412, completionTokens: 96, totalTokens: 508 },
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

export const openaiCompatibleSamples = {
  chat: chatSample,
  create_embedding: {
    embeddings: [embedding],
    embedding,
    count: 1,
    dimensions,
    model: "text-embedding-3-small",
    usage: { promptTokens: 8, completionTokens: null, totalTokens: 8 },
  } satisfies JsonValue,
  transcribe_audio: {
    text: "Hi, this is Dana from Northwind. I'm calling about the invoice we received last week. Could someone call me back this afternoon?",
    language: "english",
    duration: 9.84,
  } satisfies JsonValue,
  list_models: {
    count: 2,
    total: 2,
    models: [
      { id: "gpt-5-mini", ownedBy: "openai", created: 1754425777 },
      { id: "text-embedding-3-small", ownedBy: "system", created: 1705948997 },
    ],
  } satisfies JsonValue,
  custom_request: {
    status: 200,
    body: {
      id: "resp_68af4c1e2b7c8190",
      object: "response",
      status: "completed",
      model: "gpt-5-mini-2025-08-07",
      output_text: "Hello! How can I help you today?",
    },
  } satisfies JsonValue,
};
