import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { blankAsUnset } from "../blank-as-unset.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, HttpMethod } from "../contract.ts";
import type { FileValue } from "../files.ts";
import { isRecord, numberOf, stringOf } from "../openrouter/api.ts";
import { isBlank, jsonOf, numberOptionOf } from "../openrouter/input.ts";
import {
  assertOk,
  callApi,
  dataOf,
  downloadApi,
  endpointOf,
  hostOf,
  maxTimeoutSeconds,
  sendApi,
  usageOf,
} from "./api.ts";
import { chatBodyOf, chatResultOf, outputFormats, reasoningEfforts } from "./chat.ts";
import { audioOf, formDataOf, modelOf, requireText } from "./input.ts";
import {
  chatOutput,
  customOutput,
  embeddingOutput,
  imageOutput,
  modelsOutput,
  speechOutput,
  transcriptionOutput,
} from "./outputs.ts";
import { openaiCompatibleSamples } from "./samples.ts";
import { openaiCompatibleSetup } from "./setup.ts";

const maxImages = 10;
const maxModelResults = 500;
const maxSpeechCharacters = 100_000;
const defaultTimeoutSeconds = 120;
const listTimeoutSeconds = 60;

const methods = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const speechFormats = ["mp3", "wav", "opus", "flac", "aac"] as const;
const transcriptFormats = ["json", "verbose_json"] as const;

const speechTypes: Record<(typeof speechFormats)[number], string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  opus: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
};

const imageTypes: Record<string, { mimeType: string; extension: string }> = {
  png: { mimeType: "image/png", extension: "png" },
  jpeg: { mimeType: "image/jpeg", extension: "jpg" },
  jpg: { mimeType: "image/jpeg", extension: "jpg" },
  webp: { mimeType: "image/webp", extension: "webp" },
};

function timeoutConfigOf(fallback: number) {
  return blankAsUnset(z.coerce.number().min(1).max(maxTimeoutSeconds).default(fallback));
}

const timeoutConfig = timeoutConfigOf(defaultTimeoutSeconds);

const pairsConfig = z.array(z.object({ key: z.string(), value: z.json() })).default([]);

const timeoutField: FieldSpec = {
  kind: "text",
  name: "timeoutSeconds",
  label: "Timeout in seconds",
  help: `How long to wait for the answer. Up to ${maxTimeoutSeconds} seconds. Slow reasoning models and local servers can need a few minutes.`,
};

const modelField: FieldSpec = {
  kind: "text",
  name: "model",
  label: "Model",
  placeholder: "gpt-5-mini",
  help: "The model name as the server knows it, such as gpt-5-mini, llama-3.3-70b-versatile or llama3.2. Use List Models to see them.",
};

const options = <T extends string>(values: readonly T[], labels: Record<string, string> = {}) =>
  values.map((value) => ({ value, label: labels[value] ?? value }));

function secondsOf(value: number) {
  return Math.round(value * 1000);
}

function optionalText(value: JsonValue) {
  const text = textOf(value).trim();
  return text ? text : null;
}

const audioExtensions: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mpga": "mpga",
  "audio/mp4": "m4a",
  "audio/m4a": "m4a",
  "audio/x-m4a": "m4a",
  "video/mp4": "mp4",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/webm": "webm",
  "video/webm": "webm",
  "audio/ogg": "ogg",
  "audio/flac": "flac",
  "audio/x-flac": "flac",
};

function imageTypeOf(format: string | null) {
  return imageTypes[(format ?? "").toLowerCase()] ?? imageTypes.png!;
}

function imageExtensionOf(mimeType: string, fallback: string) {
  const known = Object.values(imageTypes).find((type) => type.mimeType === mimeType);
  if (known) return known.extension;
  return mimeType === "image/gif" ? "gif" : fallback;
}

function dataUrlBytesOf(link: string, fallbackType: string) {
  const match = /^data:([^;,]+)?((?:;[^;,]*)*?);base64,(.*)$/is.exec(link);
  if (!match) {
    throw new Error(
      "The model returned an image as a data URL that is not base64, which cannot be read.",
    );
  }
  return {
    mimeType: match[1]?.trim().toLowerCase() || fallbackType,
    bytes: new Uint8Array(Buffer.from(match[3]!, "base64")),
  };
}

function audioNameOf(file: FileValue) {
  const name = file.name || "audio";
  if (/\.[a-z0-9]{2,5}$/i.test(name)) return name;
  const extension = audioExtensions[(file.mimeType ?? "").split(";")[0]!.trim().toLowerCase()];
  return extension ? `${name}.${extension}` : name;
}

function queryOf(pairs: { key: string; value: JsonValue }[]) {
  const query: Record<string, string> = {};
  for (const { key, value } of pairs) {
    const name = key.trim();
    if (name) query[name] = textOf(value);
  }
  return query;
}

export const openaiCompatiblePlugin = definePlugin({
  id: "openai-compatible",
  name: "OpenAI Compatible",
  description:
    "Call any server that speaks the OpenAI API, such as OpenAI, Groq, Together, Ollama, LM Studio or vLLM.",
  icon: "Sparkle",
  hosts: ["*"],
  http: { maxTimeoutMs: maxTimeoutSeconds * 1000 },
  installs: {
    api_key: {
      label: "API endpoint",
      description: "Call any server that speaks the OpenAI API, such as OpenAI, Groq or Ollama.",
      setupGuide: "/general/plugins/openai-compatible/#set-up",
      setup: openaiCompatibleSetup,
      fields: [
        {
          kind: "text",
          name: "baseUrl",
          label: "Base URL",
          placeholder: "https://api.openai.com/v1",
          help: "Where the API lives, including the version path. For example https://api.groq.com/openai/v1 or http://localhost:11434/v1.",
        },
        {
          kind: "secret",
          name: "apiKey",
          label: "API key",
          placeholder: "sk-...",
          help: "Optional. Sent as a Bearer token. Local servers often need none.",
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
        const host = hostOf(values);
        const body = await callApi({ http, values, request: { path: "/models" } });
        const count = Array.isArray(isRecord(body) ? body.data : null) ? dataOf(body).length : null;
        if (count === null) return `Connected to ${host}.`;
        return `Connected to ${host}. ${count} ${count === 1 ? "model" : "models"} available.`;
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
          "{ text, json, model, finishReason, id, reasoning, usage }. text is the answer. json is the parsed answer when Output is JSON. reasoning is the model's thinking when the server returns it. usage is { promptTokens, completionTokens, totalTokens }, empty when the server does not report it.",
      },
      output: chatOutput,
      sample: openaiCompatibleSamples.chat,
      config: z.object({
        model: z.json().default(""),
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
          label: "Images",
          placeholder: "{{ nodes.drive_1.output.file }}",
          help: "Optional. An image file from another node, a link to an image, or a list of them. The model must support images.",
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
          help: "Optional. Caps the answer length. Sent as max_completion_tokens to OpenAI and its newer models, and as max_tokens otherwise.",
        },
        {
          kind: "select",
          name: "reasoning",
          label: "Reasoning effort",
          help: "How hard reasoning models think. Sent as reasoning_effort. Some servers reject it for models without reasoning.",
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
          help: "The shape the answer must follow. The server and model must support structured output.",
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
        const body = await callApi({
          http,
          values: installed,
          request: {
            method: "POST",
            path: "/chat/completions",
            json: await chatBodyOf(config, limits, files, endpointOf(installed).url.hostname),
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        return { output: chatResultOf(body, config.outputFormat, hostOf(installed)) };
      },
    },
    generate_image: {
      label: "Generate Image",
      description: "Create images from a text prompt.",
      keyPrefix: "image",
      install: "api_key",
      docs: {
        result:
          "{ images, image, count, model }. images is a list of files that other nodes such as Drive accept. image is the first one.",
      },
      output: imageOutput,
      config: z.object({
        model: z.json().default(""),
        prompt: z.json().default(""),
        size: z.json().default(""),
        quality: z.json().default(""),
        count: z.json().default("1"),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          ...modelField,
          placeholder: "gpt-image-1",
          help: "An image model the server offers, such as gpt-image-1 or dall-e-3.",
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
          name: "size",
          label: "Size",
          placeholder: "1024x1024",
          help: "Optional. Width x height in pixels. Which sizes work depends on the model.",
        },
        {
          kind: "text",
          name: "quality",
          label: "Quality",
          placeholder: "high",
          help: "Optional. Such as low, medium or high for gpt-image-1, or standard or hd for dall-e-3.",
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
      run: async ({ config, installed, http, files }) => {
        const model = modelOf(config.model);
        const prompt = requireText(config.prompt, "Enter a prompt.");
        const count = numberOptionOf(config.count, {
          label: "Number of images",
          min: 1,
          max: maxImages,
          integer: true,
        });
        const size = optionalText(config.size);
        const quality = optionalText(config.quality);
        const body = await callApi({
          http,
          values: installed,
          request: {
            method: "POST",
            path: "/images/generations",
            json: {
              model,
              prompt,
              ...(count !== null && count > 1 ? { n: count } : {}),
              ...(size ? { size } : {}),
              ...(quality ? { quality } : {}),
            },
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        const type = imageTypeOf(isRecord(body) ? stringOf(body.output_format) : null);
        const images: FileValue[] = [];
        let failure: string | null = null;
        for (const item of dataOf(body).slice(0, count ?? 1)) {
          const entry = isRecord(item) ? item : {};
          const encoded = stringOf(entry.b64_json);
          const link = stringOf(entry.url);
          const nameOf = (extension: string) => `image-${images.length + 1}.${extension}`;
          if (encoded) {
            const bytes = new Uint8Array(Buffer.from(encoded, "base64"));
            images.push(
              await files.create({ name: nameOf(type.extension), mimeType: type.mimeType, bytes }),
            );
          } else if (link && /^data:/i.test(link)) {
            const inline = dataUrlBytesOf(link, type.mimeType);
            const name = nameOf(imageExtensionOf(inline.mimeType, type.extension));
            images.push(await files.create({ name, ...inline }));
          } else if (link) {
            try {
              const response = await http.download({
                url: link,
                timeoutMs: secondsOf(config.timeoutSeconds),
              });
              if (response.bytes) {
                const contentType = response.headers["content-type"]?.split(";")[0]?.trim();
                images.push(
                  await files.create({
                    name: nameOf(type.extension),
                    mimeType: contentType || "application/octet-stream",
                    bytes: response.bytes,
                  }),
                );
              }
            } catch (error) {
              failure = error instanceof Error ? error.message : String(error);
            }
          }
        }
        if (images.length === 0 && failure) {
          throw new Error(
            `The model returned image links, but none could be downloaded. ${failure}`,
          );
        }
        if (images.length === 0) throw new Error("The model did not return an image.");
        return {
          output: { images, image: images[0] ?? null, count: images.length, model },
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
          "{ embeddings, embedding, count, dimensions, model, usage }. embeddings holds one vector per input text, in order. embedding is the first vector. usage is { promptTokens, completionTokens, totalTokens }.",
      },
      output: embeddingOutput,
      sample: openaiCompatibleSamples.create_embedding,
      config: z.object({
        model: z.json().default(""),
        input: z.json().default(""),
        dimensions: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          ...modelField,
          placeholder: "text-embedding-3-small",
          help: "An embedding model the server offers, such as text-embedding-3-small or nomic-embed-text.",
        },
        {
          kind: "textarea",
          name: "input",
          label: "Text",
          rows: 4,
          placeholder: "{{ trigger.body.text }}",
          help: "The text to embed. Pass a list of texts to embed several in one call.",
        },
        {
          kind: "text",
          name: "dimensions",
          label: "Dimensions",
          placeholder: "512",
          help: "Optional. Shortens each vector to this many numbers. Only some models support it.",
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
        const dimensions = numberOptionOf(config.dimensions, {
          label: "Dimensions",
          min: 1,
          max: 100_000,
          integer: true,
        });
        const body = await callApi({
          http,
          values: installed,
          request: {
            method: "POST",
            path: "/embeddings",
            json: {
              model,
              input: Array.isArray(input) ? input : (texts[0] ?? ""),
              ...(dimensions !== null ? { dimensions } : {}),
            },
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
    transcribe_audio: {
      label: "Transcribe Audio",
      description: "Turn speech in an audio file into text.",
      keyPrefix: "transcript",
      install: "api_key",
      docs: {
        result:
          "{ text, language, duration }. text is the transcript. language and duration in seconds are filled only when Details is set to verbose and the server reports them, otherwise they are empty.",
      },
      output: transcriptionOutput,
      sample: openaiCompatibleSamples.transcribe_audio,
      config: z.object({
        model: z.json().default(""),
        audio: z.json().default(""),
        language: z.json().default(""),
        prompt: z.json().default(""),
        responseFormat: z.enum(transcriptFormats).default("json"),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          ...modelField,
          placeholder: "whisper-1",
          help: "A speech to text model the server offers, such as whisper-1, gpt-4o-transcribe or whisper-large-v3.",
        },
        {
          kind: "text",
          name: "audio",
          label: "Audio file",
          placeholder: "{{ nodes.drive_1.output.file }}",
          help: "An audio file from another node, such as mp3, m4a, wav or webm.",
        },
        {
          kind: "text",
          name: "language",
          label: "Language",
          placeholder: "en",
          help: "Optional. The spoken language as a two-letter code. Helps accuracy and speed.",
        },
        {
          kind: "textarea",
          name: "prompt",
          label: "Prompt",
          rows: 2,
          placeholder: "Chainos, Northwind, invoice",
          help: "Optional. Names and words to expect, or text that came before the audio.",
        },
        {
          kind: "select",
          name: "responseFormat",
          label: "Details",
          help: "Verbose also returns the language and duration. Whisper models support it; gpt-4o-transcribe models do not.",
          options: [
            { value: "json", label: "Text only" },
            { value: "verbose_json", label: "Text, language and duration" },
          ],
        },
        timeoutField,
      ],
      validate: (config) => {
        if (isBlank(config.model)) return "Enter a model.";
        return isBlank(config.audio) ? "Choose an audio file." : null;
      },
      run: async ({ config, installed, http, limits, files }) => {
        const model = modelOf(config.model);
        const { file, bytes } = await audioOf(config.audio, limits, files);
        const language = optionalText(config.language);
        const prompt = optionalText(config.prompt);
        const form = formDataOf(
          {
            model,
            response_format: config.responseFormat,
            ...(language ? { language } : {}),
            ...(prompt ? { prompt } : {}),
          },
          {
            field: "file",
            name: audioNameOf(file),
            mimeType: file.mimeType || "application/octet-stream",
            bytes,
          },
        );
        const body = await callApi({
          http,
          values: installed,
          request: {
            method: "POST",
            path: "/audio/transcriptions",
            headers: { "Content-Type": form.contentType },
            bodyBytes: form.bytes,
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        const root = isRecord(body) ? body : {};
        const text = typeof body === "string" ? body.trim() : (stringOf(root.text) ?? "");
        return {
          output: {
            text,
            language: stringOf(root.language),
            duration: numberOf(root.duration),
          },
        };
      },
    },
    generate_speech: {
      label: "Generate Speech",
      description: "Turn text into spoken audio.",
      keyPrefix: "speech",
      install: "api_key",
      docs: {
        result: "{ audio, model }. audio is a file that other nodes such as Drive accept.",
      },
      output: speechOutput,
      config: z.object({
        model: z.json().default(""),
        input: z.json().default(""),
        voice: z.json().default(""),
        format: z.enum(speechFormats).default("mp3"),
        speed: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          ...modelField,
          placeholder: "gpt-4o-mini-tts",
          help: "A text to speech model the server offers, such as gpt-4o-mini-tts or tts-1.",
        },
        {
          kind: "textarea",
          name: "input",
          label: "Text",
          rows: 5,
          placeholder: "Your order has shipped and should arrive on Thursday.",
        },
        {
          kind: "text",
          name: "voice",
          label: "Voice",
          placeholder: "alloy",
          help: "The voice name, such as alloy, coral or nova. Which voices exist depends on the server.",
        },
        {
          kind: "select",
          name: "format",
          label: "File type",
          options: options(speechFormats),
        },
        {
          kind: "text",
          name: "speed",
          label: "Speed",
          placeholder: "1",
          help: "Optional. From 0.25 to 4, where 1 is normal speed.",
        },
        timeoutField,
      ],
      validate: (config) => {
        if (isBlank(config.model)) return "Enter a model.";
        if (isBlank(config.input)) return "Enter the text to speak.";
        return isBlank(config.voice) ? "Enter a voice." : null;
      },
      run: async ({ config, installed, http, files }) => {
        const model = modelOf(config.model);
        const input = requireText(config.input, "Enter the text to speak.");
        if (input.length > maxSpeechCharacters) {
          throw new Error(`The text is longer than ${maxSpeechCharacters} characters.`);
        }
        const voice = requireText(config.voice, "Enter a voice.").trim();
        const speed = numberOptionOf(config.speed, { label: "Speed", min: 0.25, max: 4 });
        const response = await downloadApi({
          http,
          values: installed,
          request: {
            method: "POST",
            path: "/audio/speech",
            json: {
              model,
              input,
              voice,
              response_format: config.format,
              ...(speed !== null ? { speed } : {}),
            },
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        if (!response.bytes || response.bytes.byteLength === 0) {
          throw new Error("The server did not return any audio.");
        }
        const audio = await files.create({
          name: `speech.${config.format}`,
          mimeType: speechTypes[config.format],
          bytes: response.bytes,
        });
        return { output: { audio, model } };
      },
    },
    list_models: {
      label: "List Models",
      description: "See which models the server offers.",
      keyPrefix: "models",
      install: "api_key",
      docs: {
        result:
          "{ count, total, models }. Each model is { id, ownedBy, created } where created is in Unix seconds. Use an id as the model of another node.",
      },
      output: modelsOutput,
      sample: openaiCompatibleSamples.list_models,
      config: z.object({
        search: z.json().default(""),
        limit: z.json().default("50"),
        timeoutSeconds: timeoutConfigOf(listTimeoutSeconds),
      }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "gpt",
          help: "Optional. Keeps models whose ID contains this text.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Most results",
          help: `From 1 to ${maxModelResults}.`,
        },
        timeoutField,
      ],
      run: async ({ config, installed, http }) => {
        const limit =
          numberOptionOf(config.limit, {
            label: "Most results",
            min: 1,
            max: maxModelResults,
            integer: true,
          }) ?? 50;
        const body = await callApi({
          http,
          values: installed,
          request: { path: "/models", timeoutMs: secondsOf(config.timeoutSeconds) },
        });
        const search = textOf(config.search).trim().toLowerCase();
        const matches = dataOf(body).filter((item) => {
          if (!isRecord(item)) return false;
          return !search || (stringOf(item.id) ?? "").toLowerCase().includes(search);
        });
        const models = matches.slice(0, limit).map((item) => {
          const model = isRecord(item) ? item : {};
          return {
            id: stringOf(model.id),
            ownedBy: stringOf(model.owned_by),
            created: numberOf(model.created),
          };
        });
        return { output: { count: models.length, total: matches.length, models } };
      },
    },
    custom_request: {
      label: "Custom Request",
      description: "Call any other endpoint of the server with the plugin's key.",
      keyPrefix: "request",
      install: "api_key",
      docs: {
        result:
          "{ status, body }. body is parsed JSON when the response is JSON, otherwise text. A 4xx or 5xx status fails the node.",
      },
      output: customOutput,
      sample: openaiCompatibleSamples.custom_request,
      config: z.object({
        method: z.enum(methods).default("POST"),
        path: z.json().default(""),
        query: pairsConfig,
        body: z.json().default(""),
        timeoutSeconds: timeoutConfig,
      }),
      fields: [
        {
          kind: "select",
          name: "method",
          label: "Method",
          options: options(methods),
        },
        {
          kind: "text",
          name: "path",
          label: "Path",
          placeholder: "/responses",
          help: "The path after the base URL. It cannot leave the base URL.",
        },
        {
          kind: "pairs",
          name: "query",
          label: "Query",
          keyPlaceholder: "limit",
          valuePlaceholder: "20",
        },
        {
          kind: "code",
          language: "json",
          name: "body",
          label: "JSON body",
          placeholder: '{ "model": "gpt-5-mini", "input": "{{ trigger.body.text }}" }',
          help: "Optional. Sent as JSON. Ignored for GET.",
          showWhen: { field: "method", equals: ["POST", "PUT", "PATCH", "DELETE"] },
        },
        timeoutField,
      ],
      validate: (config) => (isBlank(config.path) ? "Enter a path." : null),
      run: async ({ config, installed, http }) => {
        const path = requireText(config.path, "Enter a path.");
        const method: HttpMethod = config.method;
        const hasBody = method !== "GET" && !isBlank(config.body);
        const response = await sendApi({
          http,
          values: installed,
          request: {
            method,
            path,
            query: queryOf(config.query),
            ...(hasBody ? { json: jsonOf(config.body, "The JSON body") } : {}),
            timeoutMs: secondsOf(config.timeoutSeconds),
          },
        });
        assertOk(hostOf(installed), response);
        return { output: { status: response.status, body: response.body } };
      },
    },
  },
});
