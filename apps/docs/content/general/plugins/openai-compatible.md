---
title: OpenAI Compatible
description: Call any server that speaks the OpenAI API, such as OpenAI, Groq, Together, Ollama, LM Studio or vLLM.
---

The OpenAI Compatible plugin calls any server that speaks the OpenAI API. That includes OpenAI, Groq, Together, Ollama, LM Studio and vLLM. Usage is billed by the provider the base URL points to.

## Set up

This plugin works with any server that speaks the OpenAI API. You need the server's base URL and, for hosted services, a key from that service.

::steps

:::step{title="Find the base URL"}
Use the table below, or the API section of the service's own documentation. It ends with the version path, usually `/v1`.

| Provider  | Base URL                         | Where to get a key                                                             |
| --------- | -------------------------------- | ------------------------------------------------------------------------------ |
| OpenAI    | `https://api.openai.com/v1`      | [platform.openai.com/api-keys](https://platform.openai.com/api-keys)           |
| Groq      | `https://api.groq.com/openai/v1` | [console.groq.com/keys](https://console.groq.com/keys)                         |
| Together  | `https://api.together.xyz/v1`    | [api.together.ai/settings/api-keys](https://api.together.ai/settings/api-keys) |
| Ollama    | `http://localhost:11434/v1`      | None needed.                                                                   |
| LM Studio | `http://localhost:1234/v1`       | None needed.                                                                   |
:::

:::step{title="Create an API key"}
Create a key in the service's dashboard and copy it when it is shown. A local server such as Ollama needs none.

::::danger
Most services show the key only once.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **OpenAI Compatible**. Enter the **Base URL**, and the **API key** if the service needs one. Use **Extra headers** only for a gateway that wants more than a Bearer token. Choose **Test**, then **Add plugin**.

::::note
**Test** calls `GET /models` on the base URL and reports how many models the server offers. A failed test does not stop you from saving the install, so servers without `/models` still work.
::::

::::caution
A server on your own machine, such as Ollama or LM Studio, only works when ChainOS is allowed to call private network addresses and can reach that machine. ChainOS in Docker cannot reach the host's `localhost`. Use the host's address instead, such as `http://host.docker.internal:11434/v1`.
::::

:::

::

An extra `Authorization` header, in any case, replaces the Bearer header made from **API key**. Use it for gateways with another way to sign in. Extra headers cannot set `Content-Type`, `Content-Length`, `Transfer-Encoding`, `Host` or `Connection`, since each node sets those itself. Header values cannot contain line breaks. Each value in **Extra headers** is hidden in run history like the key, when it is at least 4 characters long.

An `api-version` query string on the base URL, such as `?api-version=2024-10-21`, is kept and sent on every request. Any other query string is refused. A base URL with a user name or password in it is refused. Put the key in **API key** instead.

## Actions

| Node                 | What it does                             |
| -------------------- | ---------------------------------------- |
| **Chat Completion**  | Answers a prompt as text or JSON.        |
| **Generate Image**   | Creates images from a prompt.            |
| **Create Embedding** | Turns text into vectors.                 |
| **Transcribe Audio** | Turns an audio file into text.           |
| **Generate Speech**  | Turns text into an audio file.           |
| **List Models**      | Finds the models the server offers.      |
| **Custom Request**   | Calls any other path under the base URL. |

### Chat Completion

Calls `POST /chat/completions`.

| Field                  | Notes                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| **Model**              | The model name as the server knows it, such as `gpt-5-mini`, `llama-3.3-70b-versatile` or `llama3.2`.                                       |
| **System prompt**      | Optional instructions for the model.                                                                                                        |
| **Prompt**             | What to ask. Can be left empty when **Images** is set.                                                                                      |
| **Images**             | Optional. An image file from another node, a link to an image, or a list of them.                                                           |
| **Temperature**        | Optional. 0 to 2.                                                                                                                           |
| **Max tokens**         | Optional. A cap on the length of the answer. Sent as `max_completion_tokens` to OpenAI and its newer models, and as `max_tokens` otherwise. |
| **Reasoning effort**   | **Model default**, `minimal`, `low`, `medium` or `high`. Sent as `reasoning_effort`.                                                        |
| **Output**             | **Text**, **JSON**, or **JSON that follows a schema**.                                                                                      |
| **JSON schema**        | The schema to follow, for the last option.                                                                                                  |
| **Timeout in seconds** | 1 to 600. 120 by default.                                                                                                                   |

```json
{
  "text": "Your refund for order #10482 was issued today.",
  "json": null,
  "model": "gpt-5-mini-2025-08-07",
  "finishReason": "stop",
  "id": "chatcmpl-CU7kq2vT9xLmR4pNcW8sYhJd3aFbE",
  "reasoning": null,
  "usage": { "promptTokens": 412, "completionTokens": 96, "totalTokens": 508 }
}
```

`reasoning` holds the model's thinking when the server returns it. The numbers in `usage` are empty when the server does not report them.

With **Output** set to JSON, read the parsed answer from `json`:

```text
{{ nodes.ai_1.json.category }}
```

If a reasoning model uses up **Max tokens** before it writes an answer, the node fails. Raise **Max tokens** or lower **Reasoning effort**.

### Generate Image

Calls `POST /images/generations`.

| Field                  | Notes                                                                  |
| ---------------------- | ---------------------------------------------------------------------- |
| **Model**              | An image model the server offers, such as `gpt-image-1` or `dall-e-3`. |
| **Prompt**             | What to draw.                                                          |
| **Size**               | Optional. Width x height in pixels, such as `1024x1024`.               |
| **Quality**            | Optional. Such as `low`, `medium` or `high` for `gpt-image-1`.         |
| **Number of images**   | 1 to 10. 1 by default.                                                 |
| **Timeout in seconds** | 1 to 600. 120 by default.                                              |

Returns `images`, `image`, `count` and `model`. The images come back as file values in `images`, named `image-1.png` and so on, with the first one also in `image`. Pass them to another node, such as Google Drive's **Create File**. The node keeps at most **Number of images**, even if the server returns more. The node fails if the model returns no image, or if none of the image links can be downloaded.

### Create Embedding

Calls `POST /embeddings`.

| Field                  | Notes                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| **Model**              | An embedding model the server offers, such as `text-embedding-3-small` or `nomic-embed-text`. |
| **Text**               | The text to embed. Pass a list of texts to embed several in one call.                         |
| **Dimensions**         | Optional. Shortens each vector to this many numbers. Only some models support it.             |
| **Timeout in seconds** | 1 to 600. 120 by default.                                                                     |

Returns `embeddings`, `embedding`, `count`, `dimensions`, `model` and `usage`. `embeddings` holds one vector per text, in order, and `embedding` is the first one.

### Transcribe Audio

Calls `POST /audio/transcriptions`.

| Field                  | Notes                                                                                                     |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| **Model**              | A speech to text model the server offers, such as `whisper-1`, `gpt-4o-transcribe` or `whisper-large-v3`. |
| **Audio file**         | An audio file from another node, such as mp3, m4a, wav or webm. Links are not accepted.                   |
| **Language**           | Optional. The spoken language as a two-letter code, such as `en`.                                         |
| **Prompt**             | Optional. Names and words to expect, or text that came before the audio.                                  |
| **Details**            | **Text only**, the default, or **Text, language and duration**.                                           |
| **Timeout in seconds** | 1 to 600. 120 by default.                                                                                 |

If the file name has no extension, such as `recording`, one is added from the file type, such as `recording.m4a`, since servers tell the audio format from the name.

Returns `text`, `language` and `duration`, in seconds. `language` and `duration` are filled only when **Details** is set to **Text, language and duration** and the server reports them. Whisper models support that option. `gpt-4o-transcribe` models reject it.

The audio file can be at most about 4.9 MB, since the whole request must fit in 5 MB.

### Generate Speech

Calls `POST /audio/speech`.

| Field                  | Notes                                                                                         |
| ---------------------- | --------------------------------------------------------------------------------------------- |
| **Model**              | A text to speech model the server offers, such as `gpt-4o-mini-tts` or `tts-1`.               |
| **Text**               | The text to read. Up to 100,000 characters.                                                   |
| **Voice**              | The voice name, such as `alloy`, `coral` or `nova`. Which voices exist depends on the server. |
| **File type**          | `mp3`, the default, `wav`, `opus`, `flac` or `aac`.                                           |
| **Speed**              | Optional. 0.25 to 4, where 1 is normal speed.                                                 |
| **Timeout in seconds** | 1 to 600. 120 by default.                                                                     |

Returns `audio` and `model`. The audio comes back as a file value in `audio`, named `speech.mp3` or after the file type you chose.

### List Models

Calls `GET /models`.

| Field                  | Notes                                               |
| ---------------------- | --------------------------------------------------- |
| **Search**             | Optional. Keeps models whose ID contains this text. |
| **Most results**       | 1 to 500. 50 by default.                            |
| **Timeout in seconds** | 1 to 600. 60 by default.                            |

Returns `count`, `total` and `models`. `total` is how many models matched before **Most results** was applied. Each model has an `id`, `ownedBy` and `created`, in Unix seconds. Use an `id` as the **Model** of another node.

### Custom Request

Sends a request to any path under the base URL, with the install's key and extra headers, for endpoints the other nodes do not cover.

| Field                  | Notes                                                         |
| ---------------------- | ------------------------------------------------------------- |
| **Method**             | `GET`, `POST`, `PUT`, `PATCH` or `DELETE`. `POST` by default. |
| **Path**               | The path after the base URL, such as `/responses`.            |
| **Query**              | Optional key and value pairs added to the URL.                |
| **JSON body**          | Optional. Sent as JSON. Not shown for `GET`.                  |
| **Timeout in seconds** | 1 to 600. 120 by default.                                     |

Returns `{ status, body }`. `body` is parsed JSON when the response is JSON, otherwise text. A 4xx or 5xx status fails the node.

The path cannot be a full URL, start with `//`, contain `.` or `..` segments, contain an encoded slash or backslash such as `%2F` or `%5C`, or hold a query string. Put query parameters in **Query** instead.

## Good to know

- Not every server supports every node. Ollama has no image or speech endpoint, for example. A node the server does not support fails with the server's own error.
- Servers that only speak a provider's own API, such as Anthropic's or Gemini's native formats, do not work unless they also offer an OpenAI-compatible endpoint.
- Chat Completion accepts images only, as files or links. It does not accept PDFs. Image files are sent base64 encoded in a request of at most 5 MB, so they can total about 3.7 MB. Links do not count toward that, since the server fetches them itself.
- **Reasoning effort** is sent only when it is not **Model default**. Some servers reject it for models without reasoning.
- `usage` counts tokens only. It has no cost, since prices differ by provider.
- The API key and the extra headers are only sent to the base URL. A request that is redirected to a different origin fails instead of following it.
- `localhost` and private addresses work only on a self-hosted server with `ALLOW_PRIVATE_NETWORK` turned on. See [Configuration](/self-hosted/configuration/#private-network).
- The base URL is saved in the install, so a [template](/general/workflows/templates/) that uses this plugin does not list it under outside hosts.
- Most of these nodes can run for up to 10 minutes, longer than other nodes, because models and local servers can be slow.
