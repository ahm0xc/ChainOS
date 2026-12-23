import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type { PluginFiles } from "../contract.ts";
import { isRecord, stringOf, usageOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { attachmentsOf, isBlank, jsonOf, modelListOf, modelOf, numberOptionOf } from "./input.ts";

export const outputFormats = ["text", "json_object", "json_schema"] as const;
export const reasoningEfforts = ["default", "minimal", "low", "medium", "high"] as const;

export type ChatConfig = {
  model: JsonValue;
  fallbackModels: JsonValue;
  systemPrompt: JsonValue;
  prompt: JsonValue;
  attachments: JsonValue;
  temperature: JsonValue;
  maxTokens: JsonValue;
  reasoning: (typeof reasoningEfforts)[number];
  outputFormat: (typeof outputFormats)[number];
  jsonSchema: JsonValue;
};

export function responseFormatOf(
  config: Pick<ChatConfig, "outputFormat" | "jsonSchema">,
): JsonRecord | null {
  if (config.outputFormat === "json_object") return { type: "json_object" };
  if (config.outputFormat !== "json_schema") return null;
  if (isBlank(config.jsonSchema)) throw new Error("Enter a JSON schema for the answer.");
  const schema = jsonOf(config.jsonSchema, "The JSON schema");
  if (!isRecord(schema)) throw new Error("The JSON schema must be a JSON object.");
  return { type: "json_schema", json_schema: { name: "answer", strict: true, schema } };
}

export async function chatBodyOf(
  config: ChatConfig,
  limits: EngineLimits,
  files: PluginFiles,
): Promise<JsonRecord> {
  const model = modelOf(config.model);
  const fallbacks = modelListOf(config.fallbackModels);
  const prompt = textOf(config.prompt);
  const attachments = await attachmentsOf(config.attachments, limits, files);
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
    ...(fallbacks.length > 0 ? { models: [model, ...fallbacks] } : { model }),
    messages: [
      ...(system.trim() ? [{ role: "system", content: system }] : []),
      {
        role: "user",
        content: attachments.length > 0 ? [{ type: "text", text: prompt }, ...attachments] : prompt,
      },
    ],
    ...(temperature !== null ? { temperature } : {}),
    ...(maxTokens !== null ? { max_tokens: maxTokens } : {}),
    ...(config.reasoning !== "default" ? { reasoning: { effort: config.reasoning } } : {}),
    ...(format ? { response_format: format } : {}),
  };
}

export function contentOf(content: JsonValue | undefined) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => (isRecord(part) && typeof part.text === "string" ? part.text : ""))
    .join("");
}

export function answerOf(text: string, format: ChatConfig["outputFormat"]): JsonValue {
  if (format === "text") return null;
  const opened = text.trim().replace(/^```(?:json)?/i, "");
  const unfenced = opened.endsWith("```") ? opened.slice(0, -3) : opened;
  try {
    return JSON.parse(unfenced) as JsonValue;
  } catch {
    throw new Error(
      "The model did not answer with valid JSON. Try a stricter prompt, a model that supports structured output, or the JSON schema format.",
    );
  }
}

export function chatResultOf(body: JsonValue, format: ChatConfig["outputFormat"]): JsonValue {
  const root = isRecord(body) ? body : {};
  const choice = Array.isArray(root.choices) && isRecord(root.choices[0]) ? root.choices[0] : null;
  if (!choice) throw new Error("OpenRouter returned no answer.");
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
  const reasoning = stringOf(message.reasoning);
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
