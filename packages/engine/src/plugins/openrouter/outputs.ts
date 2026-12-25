import type { JsonValue } from "../../graph.ts";
import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import { isRecord } from "./api.ts";
import type { ChatConfig } from "./chat.ts";

const maxSchemaDepth = 6;

const usageOutput = out.object(
  {
    promptTokens: out.nullable(out.number("The number of tokens in the input.", 412)),
    completionTokens: out.nullable(out.number("The number of tokens in the answer.", 96)),
    totalTokens: out.nullable(out.number("The input and answer tokens added up.", 508)),
    cost: out.nullable(out.number("What the request cost, in US dollars.", 0.0021)),
  },
  "How many tokens the request used and what it cost.",
);

function schemaOf(value: JsonValue): JsonValue {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    return null;
  }
}

function typeOf(schema: Record<string, JsonValue>) {
  const types = Array.isArray(schema.type) ? schema.type : [schema.type ?? null];
  return {
    name: types.find((type) => typeof type === "string" && type !== "null") ?? null,
    nullable: types.includes("null"),
  };
}

function shapeOfSchema(schema: JsonValue | undefined, depth = 0): OutputShape {
  if (!isRecord(schema) || depth > maxSchemaDepth) return out.unknown();
  const description = typeof schema.description === "string" ? schema.description : undefined;
  const { name, nullable } = typeOf(schema);
  const wrap = (shape: OutputShape) => (nullable ? out.nullable(shape) : shape);
  if (name === "string") return wrap(out.string(description));
  if (name === "number" || name === "integer") return wrap(out.number(description));
  if (name === "boolean") return wrap(out.boolean(description));
  if (name === "array") return wrap(out.list(shapeOfSchema(schema.items, depth + 1), description));
  if (name !== "object") return out.unknown(description);
  const properties = isRecord(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required : [];
  const fields: Record<string, OutputShape> = {};
  for (const [key, property] of Object.entries(properties)) {
    const shape = shapeOfSchema(property, depth + 1);
    fields[key] = required.includes(key) ? shape : out.optional(shape);
  }
  return wrap(
    schema.additionalProperties === false
      ? out.object(fields, description)
      : out.record(description, fields),
  );
}

export function answerOutput(config: Pick<ChatConfig, "outputFormat" | "jsonSchema">): OutputShape {
  if (config.outputFormat === "text") {
    return out.nullable(out.unknown("The parsed answer. Empty unless Output is set to JSON."));
  }
  const description = "The answer parsed as JSON.";
  if (config.outputFormat === "json_object") return out.unknown(description);
  const shape = shapeOfSchema(schemaOf(config.jsonSchema));
  return { ...shape, description: shape.description ?? description };
}

export function chatOutput(config: Pick<ChatConfig, "outputFormat" | "jsonSchema">) {
  return out.object(
    {
      text: out.string("The answer the model wrote."),
      json: answerOutput(config),
      model: out.nullable(
        out.string("The model that answered, which can be a fallback.", "openai/gpt-5"),
      ),
      finishReason: out.nullable(out.string("Why the model stopped writing.", "stop")),
      id: out.nullable(out.string("The ID of the request at OpenRouter.", "gen-1765432100-AbCdEf")),
      reasoning: out.nullable(out.string("The model's thinking, when it shared any.")),
      usage: usageOutput,
    },
    "The model's answer.",
  );
}

export const imageOutput = out.object(
  {
    images: out.list(out.file("One generated image."), "Every image the model made."),
    image: out.file("The first image."),
    count: out.number("How many images were made.", 1),
    links: out.list(
      out.string("One image address."),
      "Addresses of images the model returned that could not be downloaded here.",
    ),
    model: out.string("The model that was asked.", "google/gemini-2.5-flash-image"),
    usage: usageOutput,
  },
  "The generated images.",
);

const vectorOutput = (description: string) =>
  out.list(out.number("One number of the vector.", 0.0123), description);

export const embeddingOutput = out.object(
  {
    embeddings: out.list(
      vectorOutput("The vector of one text."),
      "One vector per text, in the order the texts were given.",
    ),
    embedding: vectorOutput("The vector of the first text."),
    count: out.number("How many vectors were made.", 1),
    dimensions: out.number("How many numbers each vector has.", 1536),
    model: out.string("The model that made the vectors.", "openai/text-embedding-3-small"),
    usage: usageOutput,
  },
  "The vectors for the text.",
);

export const modelsOutput = out.object(
  {
    count: out.number("How many models are in the list.", 50),
    total: out.number("How many models matched before the limit was applied.", 312),
    models: out.list(
      out.object(
        {
          id: out.nullable(
            out.string("The model slug to use in other nodes.", "anthropic/claude-sonnet-4.5"),
          ),
          name: out.nullable(out.string("The model's display name.", "Claude Sonnet 4.5")),
          contextLength: out.nullable(
            out.number("How many tokens the model can read at once.", 200000),
          ),
          inputModalities: out.list(
            out.string("One kind of input.", "text"),
            "The kinds of input the model accepts.",
          ),
          outputModalities: out.list(
            out.string("One kind of output.", "text"),
            "The kinds of output the model produces.",
          ),
          pricing: out.object(
            {
              prompt: out.nullable(
                out.string("The US dollar price of one input token.", "0.000003"),
              ),
              completion: out.nullable(
                out.string("The US dollar price of one answer token.", "0.000015"),
              ),
            },
            "What the model costs per token.",
          ),
        },
        "One model.",
      ),
      "The models that matched.",
    ),
  },
  "The models that matched the search.",
);

export const keyInfoOutput = out.object(
  {
    label: out.nullable(out.string("The name of the API key.", "sk-or-v1-abc...123")),
    usage: out.nullable(out.number("How much the key has spent, in US dollars.", 12.5)),
    limit: out.nullable(out.number("The key's spending limit in US dollars, if it has one.", 50)),
    limitRemaining: out.nullable(
      out.number("How much is left of the spending limit, in US dollars.", 37.5),
    ),
    isFreeTier: out.boolean("Whether the account is on the free tier."),
  },
  "The spending of the API key.",
);
