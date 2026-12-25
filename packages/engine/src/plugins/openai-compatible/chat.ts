import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { PluginFiles } from "../contract.ts";
import { isRecord, stringOf } from "../openrouter/api.ts";
import type { JsonRecord } from "../openrouter/api.ts";
import { answerOf, contentOf, responseFormatOf } from "../openrouter/chat.ts";
import { attachmentsOf, numberOptionOf } from "../openrouter/input.ts";
import { usageOf } from "./api.ts";
import { modelOf } from "./input.ts";

export const outputFormats = ["text", "json_object", "json_schema"] as const;
export const reasoningEfforts = ["default", "minimal", "low", "medium", "high"] as const;

const openaiHostPattern = /^api\.openai\.com$|\.openai\.azure\.com$/i;
const completionTokensModelPattern = /(?:^|\/|openai\.)(?:o\d|gpt-(?:[5-9]|\d{2,}))(?![a-z])/i;

// OpenAI's newer models refuse max_tokens, while many compatible servers only know that name.
function tokenLimitNameOf(host: string, model: string) {
  return openaiHostPattern.test(host) || completionTokensModelPattern.test(model)
    ? "max_completion_tokens"
    : "max_tokens";
}

export type ChatConfig = {
  model: JsonValue;
  systemPrompt: JsonValue;
  prompt: JsonValue;
  attachments: JsonValue;
  temperature: JsonValue;
  maxTokens: JsonValue;
  reasoning: (typeof reasoningEfforts)[number];
  outputFormat: (typeof outputFormats)[number];
  jsonSchema: JsonValue;
};

export async function chatBodyOf(
  config: ChatConfig,
  limits: EngineLimits,
  files: PluginFiles,
  host: string,
): Promise<JsonRecord> {
  const model = modelOf(config.model);
  const prompt = textOf(config.prompt);
  const attachments = await attachmentsOf(config.attachments, limits, files, true);
  if (!prompt.trim() && attachments.length === 0) throw new Error("Enter a prompt.");
  const system = textOf(config.systemPrompt);
  const temperature = numberOptionOf(config.temperature, {
    label: "Temperature",
    min: 0,
    max: 2,
  });
  const maxTokens = numberOptionOf(config.maxTokens, {
    label: "Max tokens",
    min: 1,
    max: 1_000_000,
    integer: true,
  });
  const format = responseFormatOf(config);
  return {
    model,
    messages: [
      ...(system.trim() ? [{ role: "system", content: system }] : []),
      {
        role: "user",
        content: attachments.length > 0 ? [{ type: "text", text: prompt }, ...attachments] : prompt,
      },
    ],
    ...(temperature !== null ? { temperature } : {}),
    ...(maxTokens !== null ? { [tokenLimitNameOf(host, model)]: maxTokens } : {}),
    ...(config.reasoning !== "default" ? { reasoning_effort: config.reasoning } : {}),
    ...(format ? { response_format: format } : {}),
  };
}

export function chatResultOf(
  body: JsonValue,
  format: ChatConfig["outputFormat"],
  host: string,
): JsonValue {
  const root = isRecord(body) ? body : {};
  const choice = Array.isArray(root.choices) && isRecord(root.choices[0]) ? root.choices[0] : null;
  if (!choice) throw new Error(`${host} returned no answer.`);
  const finishReason = stringOf(choice.finish_reason);
  if (isRecord(choice.error) || finishReason === "error") {
    const detail = isRecord(choice.error) ? stringOf(choice.error.message) : null;
    throw new Error(`The model failed while answering${detail ? `: ${detail}` : "."}`);
  }
  const message = isRecord(choice.message) ? choice.message : {};
  const text = contentOf(message.content);
  if (!text.trim()) {
    const refusal = stringOf(message.refusal);
    if (refusal) throw new Error(`The model refused to answer: ${refusal}`);
    if (finishReason === "length") {
      throw new Error(
        "The model ran out of tokens before it wrote an answer, often because a reasoning model spent them all thinking. Raise Max tokens or lower the reasoning effort.",
      );
    }
  }
  const reasoning = stringOf(message.reasoning_content) ?? stringOf(message.reasoning);
  return {
    text,
    json: answerOf(text, format),
    model: stringOf(root.model),
    finishReason,
    id: stringOf(root.id),
    reasoning: reasoning && reasoning.trim() ? reasoning : null,
    usage: usageOf(root),
  };
}
