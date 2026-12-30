import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { blankAsUnset } from "../blank-as-unset.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec } from "../contract.ts";
import type { FileValue } from "../files.ts";
import { headersOf } from "./api.ts";
import {
  apiBase,
  callOpenRouter,
  isRecord,
  maxTimeoutSeconds,
  numberOf,
  stringOf,
  usageOf,
} from "./api.ts";
import { chatBodyOf, chatResultOf, outputFormats, reasoningEfforts } from "./chat.ts";
import { attachmentsOf, isBlank, modelOf, numberOptionOf } from "./input.ts";
import {
  chatOutput,
  embeddingOutput,
  imageOutput,
  keyInfoOutput,
  modelsOutput,
} from "./outputs.ts";
import { openrouterSamples } from "./samples.ts";
import { openrouterSetup } from "./setup.ts";

const maxImages = 10;
const maxModelResults = 500;
const defaultTimeoutSeconds = 120;

const aspectRatios = [
  "default",
  "1:1",
  "16:9",
  "9:16",
  "4:3",
  "3:4",
  "3:2",
  "2:3",
  "21:9",
] as const;
const resolutions = ["default", "1K", "2K", "4K"] as const;
const qualities = ["default", "low", "medium", "high"] as const;
const imageFormats = ["default", "png", "jpeg", "webp"] as const;
const modelKinds = ["text", "image", "embeddings", "all"] as const;

const extensions: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/svg+xml": "svg",
  "image/gif": "gif",
};

const timeoutConfig = blankAsUnset(
  z.coerce.number().min(1).max(maxTimeoutSeconds).default(defaultTimeoutSeconds),
);

const timeoutField: FieldSpec = {
  kind: "text",
  name: "timeoutSeconds",
  label: "Timeout in seconds",
  help: `How long to wait for the answer. Up to ${maxTimeoutSeconds} seconds. Slow reasoning and image models can need a few minutes.`,
};

const modelField: FieldSpec = {
  kind: "text",
  name: "model",
  label: "Model",
  placeholder: "openai/gpt-5",
  help: "The model slug from openrouter.ai/models. Add :online for web search or :free for free variants where offered.",
};

const options = <T extends string>(values: readonly T[], labels: Record<string, string> = {}) =>
  values.map((value) => ({ value, label: labels[value] ?? value }));

function secondsOf(value: number) {
  return Math.round(value * 1000);
}

function requireText(value: JsonValue, message: string) {
  const text = textOf(value);
  if (!text.trim()) throw new Error(message);
  return text;
}

function dataOf(body: JsonValue): JsonValue[] {
  const data = isRecord(body) ? body.data : null;
  return Array.isArray(data) ? data : [];
}

function extensionOf(mimeType: string) {
  return extensions[mimeType] ?? "png";
}

export const openrouterPlugin = definePlugin({
  id: "openrouter",
  name: "OpenRouter",
  description: "Run language, vision, image and embedding models from many providers.",
  icon: "Sparkle",
  hosts: ["openrouter.ai"],
  http: { maxTimeoutMs: maxTimeoutSeconds * 1000 },
  installs: {
    api_key: {
      httpAuth: ({ values }) => ({ headers: headersOf(values) }),
      label: "OpenRouter API key",
      description:
        "Run language, vision, image and embedding models through OpenRouter. Billed to your OpenRouter account.",
      setupGuide: "/plugins/openrouter/#set-up",
      setup: openrouterSetup,
      fields: [
        { kind: "secret", name: "apiKey", label: "API key", placeholder: "sk-or-v1-..." },
        {
          kind: "text",
          name: "siteUrl",
          label: "Site URL",
          placeholder: "https://example.com",
          help: "Optional. Sent as HTTP-Referer so your app can appear in OpenRouter rankings.",
          optional: true,
        },
        {
          kind: "text",
          name: "appName",
          label: "App name",
          placeholder: "Chainos",
          help: "Optional. Sent as X-Title next to the site URL.",
          optional: true,
        },
      ],
      test: async ({ values, http }) => {
        const body = await callOpenRouter({ http, values, request: { url: `${apiBase}/key` } });
        const key = isRecord(body) && isRecord(body.data) ? body.data : {};
        const label = stringOf(key.label);
        const remaining = numberOf(key.limit_remaining);
        const name = label ? `the key ${label}` : "OpenRouter";
        return remaining !== null
          ? `Connected to ${name}. $${remaining.toFixed(2)} left on its limit.`
          : `Connected to ${name}.`;
      },
    },
  },
  actions: {
    chat: {
      label: "Chat Completion",
      description: "Ask a model a question and get its answer as text or JSON.",
      keyPrefix: "ai",
      install: "api_key",
      docs: {
        result:
          "{ text, json, model, finishReason, id, reasoning, usage }. text is the answer. json is the parsed answer when Output is JSON. model is the model that answered, which can be a fallback. usage is { promptTokens, completionTokens, totalTokens, cost } with cost in US dollars.",
      },
      output: chatOutput,
      sample: openrouterSamples.chat,
      config: z.object({
        model: z.json().default(""),
        fallbackModels: z.json().default(""),
        systemPrompt: z.json().default(""),
        prompt: z.json().default(""),
        attachments: z.json().default(""),
        temperature: z.json().default(""),
        maxTokens: z.json().default(""),
        reasoning: z.enum(reasoningEfforts).default("default"),
        outputFormat: z.enum(outputFormats).default("text"),
        jsonSchema: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        modelField,
        {
          kind: "textarea",
          name: "fallbackModels",
          label: "Fallback models",
          rows: 2,
          placeholder: "anthropic/claude-sonnet-5-5",
          help: "Optional. One model per line. OpenRouter tries them in order if the first model is down or refuses.",
        },
        {
          kind: "textarea",
          name: "systemPrompt",
          label: "System prompt",
          rows: 3,
          placeholder: "You are a concise support agent.",
          help: "Optional. Sets the role and rules for the model.",
        },
        {
          kind: "textarea",
          name: "prompt",
          label: "Prompt",
          rows: 6,
          placeholder: "Summarize this email: {{ trigger.body.text }}",
        },
        {
          kind: "text",
          name: "attachments",
          label: "Images and PDFs",
          placeholder: "{{ nodes.drive_1.output.file }}",
          help: "Optional. A file from another node, a link to an image or PDF, or a list of them. The model must support the input.",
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
          help: "Optional. Caps the answer length. Reasoning models count their thinking too.",
        },
        {
          kind: "select",
          name: "reasoning",
          label: "Reasoning effort",
          help: "How hard reasoning models think. Models without reasoning ignore it.",
          options: options(reasoningEfforts, { default: "Model default" }),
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
            '{ "type": "object", "properties": { "sentiment": { "type": "string" } }, "required": ["sentiment"], "additionalProperties": false }',
          help: "The shape the answer must follow. The model must support structured output.",
          showWhen: { field: "outputFormat", equals: ["json_schema"] },
        },
        timeoutField,
      ],
      validate: (config) => {
        if (isBlank(config.model)) return "Enter a model.";
        if (isBlank(config.prompt) && isBlank(config.attachments)) return "Enter a prompt.";
        if (config.outputFormat === "json_schema" && isBlank(config.jsonSchema)) {
          return "Enter a JSON schema.";
        }
        return null;
      },
      run: async ({ config, installed, http, limits, files }) => {
        const body = await callOpenRouter({
          http,
          values: installed,
          request: {
            method: "POST",
            url: `${apiBase}/chat/completions`,
            json: await chatBodyOf(config, limits, files),
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return { output: chatResultOf(body, config.outputFormat) };
      },
    },
    generate_image: {
      label: "Generate Image",
      description: "Create images from a text prompt, or edit images you pass in.",
      keyPrefix: "image",
      install: "api_key",
      docs: {
        result:
          "{ images, image, count, links, model, usage }. images is a list of files that other nodes such as Drive accept. image is the first one. links holds the address of any image the model returned as a link that could not be downloaded here, and image is null when none could be.",
      },
      output: imageOutput,
      config: z.object({
        model: z.json().default(""),
        prompt: z.json().default(""),
        references: z.json().default(""),
        aspectRatio: z.enum(aspectRatios).default("default"),
        resolution: z.enum(resolutions).default("default"),
        quality: z.enum(qualities).default("default"),
        outputFormat: z.enum(imageFormats).default("default"),
        count: z.json().default("1"),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          ...modelField,
          placeholder: "google/gemini-2.5-flash-image",
          help: "An image model from openrouter.ai/models?output_modalities=image. Use List Models to find one.",
        },
        {
          kind: "textarea",
          name: "prompt",
          label: "Prompt",
          rows: 5,
          placeholder: "A red panda astronaut floating in space, watercolor",
        },
        {
          kind: "text",
          name: "references",
          label: "Reference images",
          placeholder: "{{ nodes.drive_1.output.file }}",
          help: "Optional. Images to edit or take style from: files from other nodes or links. How many a model accepts varies.",
        },
        {
          kind: "select",
          name: "aspectRatio",
          label: "Aspect ratio",
          options: options(aspectRatios, { default: "Model default" }),
        },
        {
          kind: "select",
          name: "resolution",
          label: "Resolution",
          options: options(resolutions, { default: "Model default" }),
        },
        {
          kind: "select",
          name: "quality",
          label: "Quality",
          options: options(qualities, { default: "Model default" }),
        },
        {
          kind: "select",
          name: "outputFormat",
          label: "File type",
          options: options(imageFormats, { default: "Model default" }),
        },
        {
          kind: "text",
          name: "count",
          label: "Number of images",
          help: `From 1 to ${maxImages}. Not every model can make more than one.`,
        },
        timeoutField,
      ],
      validate: (config) => {
        if (isBlank(config.model)) return "Enter a model.";
        return isBlank(config.prompt) ? "Enter a prompt." : null;
      },
      run: async ({ config, installed, http, limits, files }) => {
        const model = modelOf(config.model);
        const prompt = requireText(config.prompt, "Enter a prompt.");
        const count = numberOptionOf(config.count, {
          label: "Number of images",
          min: 1,
          max: maxImages,
          integer: true,
        });
        const references = await attachmentsOf(config.references, limits, files, true);
        const body = await callOpenRouter({
          http,
          values: installed,
          request: {
            method: "POST",
            url: `${apiBase}/images`,
            json: {
              model,
              prompt,
              ...(count !== null && count > 1 ? { n: count } : {}),
              ...(references.length > 0 ? { input_references: references } : {}),
              ...(config.aspectRatio !== "default" ? { aspect_ratio: config.aspectRatio } : {}),
              ...(config.resolution !== "default" ? { resolution: config.resolution } : {}),
              ...(config.quality !== "default" ? { quality: config.quality } : {}),
              ...(config.outputFormat !== "default" ? { output_format: config.outputFormat } : {}),
            },
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        const images: FileValue[] = [];
        const links: string[] = [];
        for (const item of dataOf(body)) {
          const entry = isRecord(item) ? item : {};
          const mimeType = stringOf(entry.media_type) ?? "image/png";
          const encoded = stringOf(entry.b64_json);
          const link = stringOf(entry.url);
          const name = `image-${images.length + 1}.${extensionOf(mimeType)}`;
          if (encoded) {
            const bytes = new Uint8Array(Buffer.from(encoded, "base64"));
            images.push(await files.create({ name, mimeType, bytes }));
          } else if (link) {
            try {
              const { file } = await http.downloadFile({ url: link }, { name, mimeType });
              if (file) images.push(file);
            } catch {
              links.push(link);
            }
          }
        }
        if (images.length === 0 && links.length === 0) {
          throw new Error("The model did not return an image.");
        }
        return {
          output: {
            images,
            image: images[0] ?? null,
            count: images.length,
            links,
            model,
            usage: usageOf(isRecord(body) ? body : {}),
          },
        };
      },
    },
    create_embedding: {
      label: "Create Embedding",
      description: "Turn text into vectors for search, matching and clustering.",
      keyPrefix: "embedding",
      install: "api_key",
      docs: {
        result:
          "{ embeddings, embedding, count, dimensions, model, usage }. embeddings holds one vector per input text, in order. embedding is the first vector.",
      },
      output: embeddingOutput,
      sample: openrouterSamples.create_embedding,
      config: z.object({
        model: z.json().default(""),
        input: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          ...modelField,
          placeholder: "openai/text-embedding-3-small",
          help: "An embedding model from openrouter.ai/models. Use List Models with Embeddings to find one.",
        },
        {
          kind: "textarea",
          name: "input",
          label: "Text",
          rows: 4,
          placeholder: "{{ trigger.body.text }}",
          help: "The text to embed. Pass a list of texts to embed several in one call.",
        },
        timeoutField,
      ],
      validate: (config) => {
        if (isBlank(config.model)) return "Enter a model.";
        return isBlank(config.input) ? "Enter the text to embed." : null;
      },
      run: async ({ config, installed, http }) => {
        const model = modelOf(config.model);
        const input = config.input;
        if (isBlank(input)) throw new Error("Enter the text to embed.");
        const texts = Array.isArray(input) ? input : [input];
        if (texts.some((text) => typeof text !== "string" || !text.trim())) {
          throw new Error("Every text to embed must be non-empty text.");
        }
        const body = await callOpenRouter({
          http,
          values: installed,
          request: {
            method: "POST",
            url: `${apiBase}/embeddings`,
            json: { model, input: Array.isArray(input) ? input : (texts[0] ?? "") },
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        const embeddings = dataOf(body).map((item) =>
          isRecord(item) && Array.isArray(item.embedding) ? item.embedding : [],
        );
        if (embeddings.length === 0) throw new Error("The model did not return an embedding.");
        return {
          output: {
            embeddings,
            embedding: embeddings[0] ?? [],
            count: embeddings.length,
            dimensions: embeddings[0]?.length ?? 0,
            model: isRecord(body) ? (stringOf(body.model) ?? model) : model,
            usage: usageOf(isRecord(body) ? body : {}),
          },
        };
      },
    },
    list_models: {
      label: "List Models",
      description: "Find models and see their context size and price.",
      keyPrefix: "models",
      install: "api_key",
      docs: {
        result:
          "{ count, total, models }. Each model is { id, name, contextLength, inputModalities, outputModalities, pricing } where pricing is the US dollar price per token as { prompt, completion }. Use an id as the model of another node.",
      },
      output: modelsOutput,
      sample: openrouterSamples.list_models,
      config: z.object({
        kind: z.enum(modelKinds).default("text"),
        search: z.json().default(""),
        limit: z.json().default("50"),
      }),
      fields: [
        {
          kind: "select",
          name: "kind",
          label: "Models that produce",
          options: [
            { value: "text", label: "Text" },
            { value: "image", label: "Images" },
            { value: "embeddings", label: "Embeddings" },
            { value: "all", label: "Anything" },
          ],
        },
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "claude",
          help: "Optional. Keeps models whose ID or name contains this text.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Most results",
          help: `From 1 to ${maxModelResults}.`,
        },
      ],
      run: async ({ config, installed, http }) => {
        const limit =
          numberOptionOf(config.limit, {
            label: "Most results",
            min: 1,
            max: maxModelResults,
            integer: true,
          }) ?? 50;
        const isEmbeddings = config.kind === "embeddings";
        const body = await callOpenRouter({
          http,
          values: installed,
          request: {
            url: `${apiBase}${isEmbeddings ? "/embeddings/models" : "/models"}`,
            query:
              config.kind === "image" || config.kind === "all"
                ? { output_modalities: config.kind }
                : {},
            timeoutMs: 60_000,
          },
        });
        const search = textOf(config.search).trim().toLowerCase();
        const matches = dataOf(body).filter((item) => {
          if (!isRecord(item)) return false;
          if (!search) return true;
          const haystack = `${stringOf(item.id) ?? ""} ${stringOf(item.name) ?? ""}`.toLowerCase();
          return haystack.includes(search);
        });
        const models = matches.slice(0, limit).map((item) => {
          const model = isRecord(item) ? item : {};
          const architecture = isRecord(model.architecture) ? model.architecture : {};
          const pricing = isRecord(model.pricing) ? model.pricing : {};
          return {
            id: stringOf(model.id),
            name: stringOf(model.name),
            contextLength: numberOf(model.context_length),
            inputModalities: Array.isArray(architecture.input_modalities)
              ? architecture.input_modalities
              : [],
            outputModalities: Array.isArray(architecture.output_modalities)
              ? architecture.output_modalities
              : [],
            pricing: {
              prompt: stringOf(pricing.prompt),
              completion: stringOf(pricing.completion),
            },
          };
        });
        return { output: { count: models.length, total: matches.length, models } };
      },
    },
    get_key_info: {
      label: "Get Key Info",
      description: "Check how much the API key has spent and how much it has left.",
      keyPrefix: "key",
      install: "api_key",
      docs: {
        result:
          "{ label, usage, limit, limitRemaining, isFreeTier }. Amounts are in US dollars. limit and limitRemaining are null when the key has no spending limit.",
      },
      output: keyInfoOutput,
      sample: openrouterSamples.get_key_info,
      config: z.object({}),
      fields: [],
      run: async ({ installed, http }) => {
        const body = await callOpenRouter({
          http,
          values: installed,
          request: { url: `${apiBase}/key` },
        });
        const key = isRecord(body) && isRecord(body.data) ? body.data : {};
        return {
          output: {
            label: stringOf(key.label),
            usage: numberOf(key.usage),
            limit: numberOf(key.limit),
            limitRemaining: numberOf(key.limit_remaining),
            isFreeTier: key.is_free_tier === true,
          },
        };
      },
    },
  },
});
