import { answerOutput } from "../openrouter/outputs.ts";
import { out } from "../output.ts";
import type { ChatConfig } from "./chat.ts";

const usageOutput = out.object(
  {
    promptTokens: out.nullable(out.number("The number of tokens in the input.", 412)),
    completionTokens: out.nullable(out.number("The number of tokens in the answer.", 96)),
    totalTokens: out.nullable(out.number("The input and answer tokens added up.", 508)),
  },
  "How many tokens the request used. Empty when the server does not report it.",
);

export function chatOutput(config: Pick<ChatConfig, "outputFormat" | "jsonSchema">) {
  return out.object(
    {
      text: out.string("The answer the model wrote."),
      json: answerOutput(config),
      model: out.nullable(out.string("The model that answered.", "gpt-5-mini")),
      finishReason: out.nullable(out.string("Why the model stopped writing.", "stop")),
      id: out.nullable(out.string("The ID the server gave the request.", "chatcmpl-AbC123")),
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
    model: out.string("The model that was asked.", "gpt-image-1"),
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
    model: out.string("The model that made the vectors.", "text-embedding-3-small"),
    usage: usageOutput,
  },
  "The vectors for the text.",
);

export const transcriptionOutput = out.object(
  {
    text: out.string("The words spoken in the audio."),
    language: out.nullable(
      out.string("The language the server detected, when it reports one.", "english"),
    ),
    duration: out.nullable(
      out.number("The length of the audio in seconds, when the server reports it.", 42.6),
    ),
  },
  "The transcript of the audio.",
);

export const speechOutput = out.object(
  {
    audio: out.file("The spoken audio."),
    model: out.string("The model that spoke.", "gpt-4o-mini-tts"),
  },
  "The generated speech.",
);

export const modelsOutput = out.object(
  {
    count: out.number("How many models are in the list.", 2),
    total: out.number("How many models matched before the limit was applied.", 2),
    models: out.list(
      out.object(
        {
          id: out.nullable(out.string("The model name to use in other nodes.", "gpt-5-mini")),
          ownedBy: out.nullable(out.string("Who publishes the model.", "openai")),
          created: out.nullable(
            out.number("When the model was added, in Unix seconds.", 1754425777),
          ),
        },
        "One model.",
      ),
      "The models that matched.",
    ),
  },
  "The models the server offers.",
);

export const customOutput = out.object(
  {
    status: out.number("The HTTP status of the response.", 200),
    body: out.unknown("The response, parsed as JSON when it is JSON, otherwise text."),
  },
  "The server's response.",
);
