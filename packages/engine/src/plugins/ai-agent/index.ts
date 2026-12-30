import { z } from "zod";

import { defaultHandle } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import { waitUnits } from "../core/schemas.ts";
import { unitOptions } from "../core/wait.ts";
import { callApi, dataOf, hostOf } from "../openai-compatible/api.ts";
import { isRecord } from "../openrouter/api.ts";
import { isBlank } from "../openrouter/input.ts";
import { outputFormats, runAgent } from "./agent.ts";
import { endpointValuesOf, maxTimeoutSeconds, providers } from "./api.ts";
import { maxMemoryMessages } from "./memory.ts";
import { agentOutput } from "./outputs.ts";
import { agentSample } from "./samples.ts";
import { aiAgentSetup } from "./setup.ts";

export const toolsHandle = "tools";

const maxSteps = 50;

export const aiAgentPlugin = definePlugin({
  id: "ai_agent",
  name: "AI Agent",
  description:
    "Let a model decide which nodes to call as tools, remember conversations and answer when it is done.",
  icon: "Sparkle",
  hosts: ["*"],
  http: { maxTimeoutMs: maxTimeoutSeconds * 1000 },
  installs: {
    model: {
      label: "AI model provider",
      description:
        "The service that runs the agent's model, such as OpenAI, Anthropic, Gemini, OpenRouter or Ollama.",
      setupGuide: "/plugins/ai-agent/#set-up",
      setup: aiAgentSetup,
      fields: [
        {
          kind: "select",
          name: "provider",
          label: "Provider",
          options: providers.map((provider) => ({ value: provider.value, label: provider.label })),
        },
        {
          kind: "secret",
          name: "apiKey",
          label: "API key",
          placeholder: "sk-...",
          help: "Sent as a Bearer token. Local servers such as Ollama need none.",
          optional: true,
        },
        {
          kind: "text",
          name: "baseUrl",
          label: "Base URL",
          placeholder: "https://api.openai.com/v1",
          help: "Leave empty to use the provider's usual address. Needed for Other OpenAI-compatible server.",
          optional: true,
        },
        {
          kind: "secret",
          name: "headers",
          label: "Extra headers",
          placeholder: '{ "X-Gateway-Key": "..." }',
          help: "Optional. A JSON object of headers to send with every request, for gateways and proxies.",
          optional: true,
        },
      ],
      test: async ({ values, http }) => {
        const endpoint = endpointValuesOf(values);
        const host = hostOf(endpoint);
        const body = await callApi({ http, values: endpoint, request: { path: "/models" } });
        const count = Array.isArray(isRecord(body) ? body.data : null) ? dataOf(body).length : null;
        if (count === null) return `Connected to ${host}.`;
        return `Connected to ${host}. ${count} ${count === 1 ? "model" : "models"} available.`;
      },
    },
  },
  actions: {
    agent: {
      label: "AI Agent",
      description:
        "Give a model a task and the nodes connected to Tools. It calls them as needed, then answers.",
      keyPrefix: "agent",
      install: "model",
      toolHandle: toolsHandle,
      resumesOnRetry: true,
      docs: {
        result:
          "{ text, json, steps, turns, model, finishReason, usage, memory }. text is the final answer. json is the parsed answer when Output is JSON. steps lists each tool call as { tool, args, output, error }, with approval { decision, decidedBy, via, reason, decidedAt } when the tool asked for approval. memory is { key, messages } when Memory key is set.",
        outputs:
          "tools (connect action nodes here; each one becomes a tool the agent can call, and their fields read the agent's arguments with fromAI(name, description, type, default); a tool node with needsApproval true pauses the run until a person approves or rejects each call), out (Done, runs once the agent has answered)",
      },
      output: agentOutput,
      sample: agentSample,
      config: z.object({
        model: z.json().default(""),
        systemPrompt: z.json().default(""),
        prompt: z.json().default(""),
        attachments: z.json().default(""),
        toolDescriptions: z.array(z.object({ key: z.string(), value: z.json() })).default([]),
        memoryKey: z.json().default(""),
        memorySize: z.coerce.number().int().min(2).max(maxMemoryMessages).default(20),
        maxSteps: z.coerce.number().int().min(1).max(maxSteps).default(10),
        temperature: z.json().default(""),
        maxTokens: z.json().default(""),
        outputFormat: z.enum(outputFormats).default("text"),
        jsonSchema: z.json().default(""),
        timeoutSeconds: z.coerce.number().min(1).max(maxTimeoutSeconds).default(120),
        approvalLimitAmount: z.json().default(""),
        approvalLimitUnit: z.enum(waitUnits).default("hours"),
      }),
      fields: [
        {
          kind: "text",
          name: "model",
          label: "Model",
          placeholder: "gpt-5-mini",
          help: "The model name as the provider knows it, such as gpt-5-mini, claude-sonnet-5-5, gemini-2.5-flash or openai/gpt-5 on OpenRouter. It must support tool calling.",
        },
        {
          kind: "textarea",
          name: "systemPrompt",
          label: "System prompt",
          rows: 4,
          placeholder: "You are a support agent for Acme. Look up orders before you answer.",
          help: "Optional. The agent's role, rules and when to use which tool.",
        },
        {
          kind: "textarea",
          name: "prompt",
          label: "Prompt",
          rows: 5,
          placeholder: "{{ trigger.body.message }}",
          help: "The task or the user's message.",
        },
        {
          kind: "text",
          name: "attachments",
          label: "Images",
          placeholder: "{{ nodes.drive_1.output.file }}",
          help: "Optional. An image file from another node, a link to an image, or a list of them. The model must support images.",
        },
        {
          kind: "pairs",
          name: "toolDescriptions",
          label: "Tool descriptions",
          keyPlaceholder: "gmail_1",
          valuePlaceholder: "Send an email to a customer.",
          help: "Optional. Tell the agent what each tool node is for, by its key. Without one, the agent sees the node's name and what it does.",
        },
        {
          kind: "text",
          name: "memoryKey",
          label: "Memory key",
          placeholder: "{{ trigger.body.chatId }}",
          help: "Optional. Runs with the same key share one conversation, so the agent remembers earlier messages. Leave empty for no memory.",
        },
        {
          kind: "text",
          name: "memorySize",
          label: "Messages to remember",
          help: `How many recent messages the memory keeps, up to ${maxMemoryMessages}.`,
        },
        {
          kind: "text",
          name: "maxSteps",
          label: "Max steps",
          help: `How many times the agent may ask the model before it must answer, up to ${maxSteps}. Each round of tool calls is one step.`,
        },
        {
          kind: "text",
          name: "temperature",
          label: "Temperature",
          placeholder: "0.7",
          help: "Optional. From 0 for steady answers to 2 for varied ones.",
        },
        {
          kind: "text",
          name: "maxTokens",
          label: "Max tokens",
          placeholder: "1024",
          help: "Optional. Caps the length of each model reply.",
        },
        {
          kind: "select",
          name: "outputFormat",
          label: "Output",
          options: [
            { value: "text", label: "Text" },
            { value: "json_object", label: "JSON" },
            { value: "json_schema", label: "JSON that follows a schema" },
          ],
        },
        {
          kind: "code",
          language: "json",
          name: "jsonSchema",
          label: "JSON schema",
          placeholder:
            '{ "type": "object", "properties": { "reply": { "type": "string" } }, "required": ["reply"], "additionalProperties": false }',
          help: "The shape the final answer must follow. The provider and model must support structured output.",
          showWhen: { field: "outputFormat", equals: ["json_schema"] },
        },
        {
          kind: "text",
          name: "timeoutSeconds",
          label: "Timeout in seconds",
          help: `How long to wait for each model reply. Up to ${maxTimeoutSeconds} seconds.`,
        },
        {
          kind: "text",
          name: "approvalLimitAmount",
          label: "Reject approvals after",
          placeholder: "No limit",
          help: "Only for tools that ask for approval. When nobody answers a request in this much time it counts as rejected. Leave empty to wait as long as the server allows.",
        },
        {
          kind: "select",
          name: "approvalLimitUnit",
          label: "Unit",
          options: unitOptions,
        },
      ],
      outputs: () => [
        { id: toolsHandle, label: "Tools" },
        { id: defaultHandle, label: "Done" },
      ],
      validate: (config) => {
        if (isBlank(config.model)) return "Enter a model.";
        if (isBlank(config.prompt) && isBlank(config.attachments)) return "Enter a prompt.";
        if (config.outputFormat === "json_schema" && isBlank(config.jsonSchema)) {
          return "Enter a JSON schema.";
        }
        return null;
      },
      run: async ({
        config,
        installed,
        http,
        files,
        storage,
        limits,
        tools,
        setInput,
        resumed,
        suspend,
      }) => ({
        output: await runAgent({
          config,
          installed,
          http,
          files,
          storage,
          limits,
          tools,
          setInput,
          resumed,
          suspend,
        }),
      }),
    },
  },
});
