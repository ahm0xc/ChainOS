---
title: OpenRouter
description: Run language, vision, image and embedding models from many providers.
---

The OpenRouter plugin runs AI models from many providers through one account. Usage is billed to your OpenRouter account.

## Install

| Install                | Field                   | Notes                                                                   |
| ---------------------- | ----------------------- | ----------------------------------------------------------------------- |
| **OpenRouter API key** | **API key**             | From openrouter.ai, under Settings, then Keys. Starts with `sk-or-v1-`. |
|                        | **Site URL (optional)** | Shown on OpenRouter's rankings.                                         |
|                        | **App name (optional)** | Shown on OpenRouter's rankings.                                         |

## Actions

| Node                 | What it does                               |
| -------------------- | ------------------------------------------ |
| **Chat Completion**  | Answers a prompt as text or JSON.          |
| **Generate Image**   | Creates or edits images.                   |
| **Create Embedding** | Turns text into vectors.                   |
| **List Models**      | Finds models and their prices.             |
| **Get Key Info**     | Reads the key's spend and remaining limit. |

### Chat Completion

| Field                  | Notes                                                         |
| ---------------------- | ------------------------------------------------------------- |
| **Model**              | A model id from OpenRouter, typed in, such as `openai/gpt-5`. |
| **Fallback models**    | Models to try if the first is unavailable.                    |
| **System prompt**      | Optional instructions for the model.                          |
| **Prompt**             | What to ask.                                                  |
| **Images and PDFs**    | File values or links for the model to read.                   |
| **Temperature**        | 0 to 2.                                                       |
| **Max tokens**         | A cap on the length of the answer.                            |
| **Reasoning effort**   | For models that support it.                                   |
| **Output**             | **Text**, **JSON**, or **JSON that follows a schema**.        |
| **JSON schema**        | The schema to follow, for the last option.                    |
| **Timeout in seconds** | 120 by default, 600 at most.                                  |

```json
{
  "text": "The customer is asking for a refund.",
  "json": null,
  "model": "openai/gpt-5",
  "finishReason": "stop",
  "usage": { "cost": 0.0021 }
}
```

With **Output** set to JSON, read the parsed answer from `json`:

```text
{{ nodes.ai_1.json.category }}
```

### Generate Image

Takes a **Model**, a **Prompt** and optional **Reference images**, with settings for aspect ratio, resolution, quality, file type and the number of images, from 1 to 10.

The images come back as file values in `images`, with the first one also in `image`. Pass them to another node, such as Google Drive's **Create File**.

### Create Embedding

Takes a **Model** and **Text**, which can be one text or a list. The vectors come back in `embeddings`, with the first one also in `embedding`.

## Good to know

- A model id can carry OpenRouter's suffixes, such as `:online` and `:free`.
- `usage.cost` is in US dollars.
- Attached files can total about 5 MB. Links do not count toward that.
- Chat Completion accepts images and PDFs. Generate Image accepts images only.
- These nodes can run for up to 10 minutes, longer than other nodes, because models can be slow.
