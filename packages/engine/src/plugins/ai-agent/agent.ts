import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import type {
  InstallValues,
  NodeTool,
  NodeToolResult,
  PluginFiles,
  PluginHttp,
  PluginStorage,
} from "../contract.ts";
import { callApi, hostOf } from "../openai-compatible/api.ts";
import { isRecord, numberOf, stringOf } from "../openrouter/api.ts";
import type { JsonRecord } from "../openrouter/api.ts";
import { answerOf, contentOf, responseFormatOf } from "../openrouter/chat.ts";
import { attachmentsOf, numberOptionOf } from "../openrouter/input.ts";
import { endpointValuesOf } from "./api.ts";
import { loadMemory, saveMemory, sessionOf } from "./memory.ts";
import type { MemoryMessage } from "./memory.ts";

export const outputFormats = ["text", "json_object", "json_schema"] as const;

export const maxToolResultCharacters = 20_000;

export type AgentConfig = {
  model: JsonValue;
  systemPrompt: JsonValue;
  prompt: JsonValue;
  attachments: JsonValue;
  toolDescriptions: { key: string; value: JsonValue }[];
  memoryKey: JsonValue;
  memorySize: number;
  maxSteps: number;
  temperature: JsonValue;
  maxTokens: JsonValue;
  outputFormat: (typeof outputFormats)[number];
  jsonSchema: JsonValue;
  timeoutSeconds: number;
};

export type AgentRun = {
  config: AgentConfig;
  installed: InstallValues | null;
  http: PluginHttp;
  files: PluginFiles;
  storage: PluginStorage;
  limits: EngineLimits;
  tools: NodeTool[];
  setInput: (input: JsonValue) => void;
};

type ToolCall = { id: string; name: string; arguments: string };

type Usage = {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
};

function modelOf(value: JsonValue) {
  const model = textOf(value).trim();
  if (!model) throw new Error("Enter a model, such as gpt-5-mini.");
  return model;
}

function toolCallsOf(message: JsonRecord): ToolCall[] {
  const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  return calls.filter(isRecord).map((call, index) => {
    const fn = isRecord(call.function) ? call.function : {};
    const raw = fn.arguments;
    return {
      id: stringOf(call.id) ?? `call_${index}`,
      name: stringOf(fn.name) ?? "",
      arguments: typeof raw === "string" ? raw : JSON.stringify(raw ?? {}),
    };
  });
}

function argsOf(raw: string): { [key: string]: JsonValue } | null {
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as JsonValue;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function toolResultText(result: NodeToolResult) {
  const text =
    result.error !== null
      ? JSON.stringify({ error: result.error })
      : typeof result.output === "string"
        ? result.output
        : JSON.stringify(result.output ?? null);
  if (text.length <= maxToolResultCharacters) return text;
  return `${text.slice(0, maxToolResultCharacters)}... (cut short, ${text.length} characters in all)`;
}

function addUsage(total: Usage, root: JsonRecord) {
  const usage = isRecord(root.usage) ? root.usage : null;
  if (!usage) return;
  const add = (current: number | null, value: JsonValue | undefined) => {
    const number = numberOf(value);
    return number === null ? current : (current ?? 0) + number;
  };
  total.promptTokens = add(total.promptTokens, usage.prompt_tokens);
  total.completionTokens = add(total.completionTokens, usage.completion_tokens);
  total.totalTokens = add(total.totalTokens, usage.total_tokens);
}

function assertAnswered(choice: JsonRecord, message: JsonRecord, text: string) {
  const finishReason = stringOf(choice.finish_reason);
  if (isRecord(choice.error) || finishReason === "error") {
    const detail = isRecord(choice.error) ? stringOf(choice.error.message) : null;
    throw new Error(`The model failed while answering${detail ? `: ${detail}` : "."}`);
  }
  if (text.trim()) return;
  const refusal = stringOf(message.refusal);
  if (refusal) throw new Error(`The model refused to answer: ${refusal}`);
  if (finishReason === "length") {
    throw new Error(
      "The model ran out of tokens before it wrote an answer. Raise Max tokens, or leave it empty.",
    );
  }
}

async function callTool(tools: Map<string, NodeTool>, call: ToolCall): Promise<NodeToolResult> {
  const tool = tools.get(call.name);
  if (!tool) {
    const names = [...tools.keys()].join(", ") || "none";
    return {
      output: null,
      error: `There is no tool called ${call.name}. The tools are: ${names}.`,
    };
  }
  const args = argsOf(call.arguments);
  if (!args) {
    return {
      output: null,
      error: "The arguments were not a JSON object. Call the tool again with valid JSON.",
    };
  }
  return tool.call(args);
}

export async function runAgent(run: AgentRun): Promise<JsonValue> {
  const { config, http } = run;
  const values = endpointValuesOf(run.installed);
  const host = hostOf(values);
  const model = modelOf(config.model);
  const prompt = textOf(config.prompt);
  const attachments = await attachmentsOf(config.attachments, run.limits, run.files, true);
  if (!prompt.trim() && attachments.length === 0) throw new Error("Enter a prompt.");
  const system = textOf(config.systemPrompt).trim();
  const temperature = numberOptionOf(config.temperature, { label: "Temperature", min: 0, max: 2 });
  const maxTokens = numberOptionOf(config.maxTokens, {
    label: "Max tokens",
    min: 1,
    max: 1_000_000,
    integer: true,
  });
  const format = responseFormatOf(config);
  const session = sessionOf(textOf(config.memoryKey));
  const history = session ? await loadMemory(run.storage, session) : [];
  const descriptions = new Map(
    config.toolDescriptions.map((pair) => [pair.key.trim(), textOf(pair.value).trim()]),
  );
  const tools = new Map(run.tools.map((tool) => [tool.name, tool]));
  const toolSpecs = run.tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: descriptions.get(tool.name) || tool.description,
      parameters: tool.parameters,
    },
  }));

  run.setInput({
    model,
    systemPrompt: system,
    prompt,
    tools: toolSpecs,
    memoryKey: session || null,
    history: history.length,
  });

  const messages: JsonValue[] = [
    ...(system ? [{ role: "system", content: system }] : []),
    ...history,
    {
      role: "user",
      content: attachments.length > 0 ? [{ type: "text", text: prompt }, ...attachments] : prompt,
    },
  ];
  const steps: JsonValue[] = [];
  const usage: Usage = { promptTokens: null, completionTokens: null, totalTokens: null };

  for (let turn = 1; turn <= config.maxSteps; turn++) {
    const body = await callApi({
      http,
      values,
      request: {
        method: "POST",
        path: "/chat/completions",
        json: {
          model,
          messages,
          ...(toolSpecs.length > 0 ? { tools: toolSpecs } : {}),
          ...(temperature !== null ? { temperature } : {}),
          ...(maxTokens !== null ? { max_tokens: maxTokens } : {}),
          ...(format ? { response_format: format } : {}),
        },
        timeoutMs: Math.round(config.timeoutSeconds * 1000),
      },
    });
    const root = isRecord(body) ? body : {};
    addUsage(usage, root);
    const choice =
      Array.isArray(root.choices) && isRecord(root.choices[0]) ? root.choices[0] : null;
    if (!choice) throw new Error(`${host} returned no answer.`);
    const message = isRecord(choice.message) ? choice.message : {};
    const text = contentOf(message.content);
    const calls = toolCallsOf(message);

    if (calls.length === 0) {
      assertAnswered(choice, message, text);
      const json = answerOf(text, config.outputFormat);
      const remembered: MemoryMessage[] = [
        ...history,
        { role: "user", content: prompt },
        { role: "assistant", content: text },
      ];
      const kept = session
        ? await saveMemory(run.storage, session, remembered, config.memorySize)
        : null;
      return {
        text,
        json,
        steps,
        turns: turn,
        model: stringOf(root.model) ?? model,
        finishReason: stringOf(choice.finish_reason),
        usage,
        memory: session ? { key: session, messages: kept } : null,
      };
    }

    messages.push({
      role: "assistant",
      content: text || null,
      tool_calls: calls.map((call) => ({
        id: call.id,
        type: "function",
        function: { name: call.name, arguments: call.arguments },
      })),
    });
    for (const call of calls) {
      const result = await callTool(tools, call);
      steps.push({
        tool: call.name,
        args: argsOf(call.arguments),
        output: result.output,
        error: result.error,
      });
      messages.push({ role: "tool", tool_call_id: call.id, content: toolResultText(result) });
    }
  }

  throw new Error(
    `The agent used all ${config.maxSteps} steps without a final answer. Raise Max steps, or give it a smaller task.`,
  );
}
