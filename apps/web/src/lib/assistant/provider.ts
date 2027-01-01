import { uuidv7 } from "~/lib/id";

import type { AssistantConfig } from "./config";

export type ProviderTool = {
  type: "function";
  function: { name: string; description: string; parameters: unknown };
};

export type ProviderToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ProviderMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ProviderToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

type StreamChunk = {
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: { index?: number; function?: { name?: string; arguments?: string } }[];
    };
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_tokens_details?: { cached_tokens?: number } | null;
  } | null;
  error?: { message?: string };
};

export type TokenUsage = { input: number; cachedInput: number; output: number };

const requestTimeoutMs = 5 * 60_000;

export function isAbort(error: unknown) {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

async function* dataLines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const lines = buffer.split("\n");
      buffer = done ? "" : (lines.pop() ?? "");
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith("data:")) yield trimmed.slice(5).trim();
      }
      if (done) return;
    }
  } finally {
    reader.releaseLock();
  }
}

export async function streamCompletion({
  config,
  messages,
  tools,
  signal,
  onText,
}: {
  config: AssistantConfig;
  messages: ProviderMessage[];
  tools: ProviderTool[];
  signal: AbortSignal;
  onText: (delta: string) => void;
}): Promise<{ content: string; toolCalls: ProviderToolCall[]; usage: TokenUsage | null }> {
  const response = await fetch(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      messages,
      tools,
      stream: true,
      stream_options: { include_usage: true },
    }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(requestTimeoutMs)]),
  });

  if (!response.ok || !response.body) {
    const detail = await response.text().catch(() => "");
    console.error(`The AI provider answered ${response.status}. ${detail.slice(0, 2000)}`);
    throw new Error(
      response.status === 429
        ? "The AI provider is busy right now. Try again in a moment."
        : "The AI provider could not answer. Try again in a moment.",
    );
  }

  let content = "";
  let usage: TokenUsage | null = null;
  const calls: { name: string; arguments: string }[] = [];

  for await (const line of dataLines(response.body)) {
    if (!line || line === "[DONE]") continue;
    let chunk: StreamChunk;
    try {
      chunk = JSON.parse(line) as StreamChunk;
    } catch {
      continue;
    }
    if (chunk.error) {
      console.error(`The AI provider failed mid-answer. ${chunk.error.message ?? ""}`);
      throw new Error("The AI provider stopped mid-answer. Try again in a moment.");
    }
    if (chunk.usage) {
      usage = {
        input: chunk.usage.prompt_tokens ?? 0,
        cachedInput: chunk.usage.prompt_tokens_details?.cached_tokens ?? 0,
        output: chunk.usage.completion_tokens ?? 0,
      };
    }
    const delta = chunk.choices?.[0]?.delta;
    if (!delta) continue;
    if (delta.content) {
      content += delta.content;
      onText(delta.content);
    }
    for (const part of delta.tool_calls ?? []) {
      const index =
        part.index ?? (part.function?.name ? calls.length : Math.max(calls.length - 1, 0));
      const call = (calls[index] ??= { name: "", arguments: "" });
      if (part.function?.name) call.name += part.function.name;
      if (part.function?.arguments) call.arguments += part.function.arguments;
    }
  }

  // Some providers leave out call ids or reuse them between turns, so every call gets one of ours.
  const toolCalls = calls
    .filter((call) => call?.name)
    .map((call) => ({
      id: `call_${uuidv7().replaceAll("-", "")}`,
      type: "function" as const,
      function: { name: call.name, arguments: call.arguments || "{}" },
    }));

  return { content, toolCalls, usage };
}
