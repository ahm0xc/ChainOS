---
title: AI Agent
description: Let a model decide which nodes to call as tools, remember conversations and answer when it is done.
---

The AI Agent plugin adds an **AI Agent** node. You give it a task and connect other nodes to its **Tools** output. The model decides which of those nodes to call, with which values, reads what they return and keeps going until it can answer. Usage is billed by the provider you choose.

## Set up

The agent needs a model that supports tool calling, from any provider that speaks the OpenAI API.

::steps

:::step{title="Pick a provider"}
Choose the service that runs the model. **Base URL** can stay empty for the providers in this table.

| Provider      | Usual base URL                                            | Where to get a key                                                                 |
| ------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| OpenAI        | `https://api.openai.com/v1`                               | [platform.openai.com/api-keys](https://platform.openai.com/api-keys)               |
| Anthropic     | `https://api.anthropic.com/v1`                            | [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys) |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey)                   |
| OpenRouter    | `https://openrouter.ai/api/v1`                            | [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys)                 |
| Groq          | `https://api.groq.com/openai/v1`                          | [console.groq.com/keys](https://console.groq.com/keys)                             |
| Mistral       | `https://api.mistral.ai/v1`                               | [console.mistral.ai/api-keys](https://console.mistral.ai/api-keys)                 |
| Ollama        | `http://localhost:11434/v1`                               | None needed.                                                                       |

For any other server, choose **Other OpenAI-compatible server** and enter its **Base URL**.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **AI Agent**. Pick the **Provider**, paste the **API key**, choose **Test**, then **Add plugin**.

::::note
**Test** calls `GET /models`. Some providers do not offer it, so a failed test does not stop you from saving the plugin.
::::

:::

::

## The AI Agent node

The node has two outputs:

- **Tools**: every node connected here becomes a tool the agent can call. These nodes do not run in turn like the rest of the workflow. They run only when the agent calls them, as often as it likes.
- **Done**: runs once the agent has answered.

| Field                    | Notes                                                                                                 |
| ------------------------ | ----------------------------------------------------------------------------------------------------- |
| **Model**                | The model name as the provider knows it, such as `gpt-5-mini`, `claude-sonnet-5-5` or `openai/gpt-5`. |
| **System prompt**        | Optional. The agent's role, its rules, and when to use which tool.                                    |
| **Prompt**               | The task, or the user's message, such as `{{ trigger.body.message }}`.                                |
| **Images**               | Optional. An image file from another node, a link to an image, or a list of them.                     |
| **Tool descriptions**    | Optional. Pairs of a tool node's key and what it is for.                                              |
| **Memory key**           | Optional. Runs with the same key share one conversation. Leave empty for no memory.                   |
| **Messages to remember** | 2 to 200. 20 by default.                                                                              |
| **Max steps**            | 1 to 50. 10 by default. How many times the agent may ask the model before it must answer.             |
| **Temperature**          | Optional. 0 to 2.                                                                                     |
| **Max tokens**           | Optional. A cap on the length of each model reply.                                                    |
| **Output**               | **Text**, **JSON**, or **JSON that follows a schema**.                                                |
| **JSON schema**          | The schema the final answer must follow, for the last option.                                         |
| **Timeout in seconds**   | 1 to 600. 120 by default. Applies to each model reply.                                                |

```json
{
  "text": "Order #10482 shipped yesterday with UPS. I emailed the tracking link to dana@example.com.",
  "json": null,
  "steps": [
    {
      "tool": "http_1",
      "args": { "orderId": "10482" },
      "output": { "status": "shipped", "carrier": "UPS" },
      "error": null
    },
    {
      "tool": "gmail_1",
      "args": { "to": "dana@example.com", "subject": "Your order has shipped" },
      "output": { "id": "18c2f4a9d1e7b3a0" },
      "error": null
    }
  ],
  "turns": 3,
  "model": "gpt-5-mini",
  "finishReason": "stop",
  "usage": { "promptTokens": 1840, "completionTokens": 212, "totalTokens": 2052 },
  "memory": null
}
```

`steps` lists every tool call in order. `usage` adds up the tokens of every model call the agent made.

## Tools

Any action node can be a tool: an HTTP Request, a Code node, Gmail's **Send Email**, a Google Sheets lookup, **Run Workflow**, or another AI Agent.

### Let the agent fill in values with fromAI

In a tool node's fields, `fromAI()` reads a value the agent chooses when it calls the tool:

```text
{{ fromAI("to", "The customer's email address") }}
```

| Argument        | Notes                                                                                       |
| --------------- | ------------------------------------------------------------------------------------------- |
| **name**        | The parameter's name, such as `to`.                                                         |
| **description** | Optional. Tells the agent what to put there.                                                |
| **type**        | Optional. `string`, the default, `number`, `integer`, `boolean`, `object` or `array`.       |
| **default**     | Optional. Used when the agent leaves the value out. A parameter with a default is optional. |

ChainOS reads every `fromAI()` in a tool node's fields and tells the agent which parameters the tool takes. Write each name and description as plain text in quotes, so ChainOS can find them. A field can mix fixed text and `fromAI()`, and other expressions still work beside it:

```text
Hello {{ fromAI("name", "The customer's first name") }}, your order {{ trigger.body.orderId }} has shipped.
```

`fromAI()` also works inside a Code node.

### How the agent sees a tool

The agent knows a tool by the node's key, such as `gmail_1`, and by a description. Without one in **Tool descriptions**, the description is the node's name and what it does, such as "Send Email. Send an email from your Gmail account." Give a clear key and description to tools the agent mixes up.

### When a tool fails

The error goes back to the agent, which can try again or answer without it. The run goes on. The failed call shows in the run history like any other failed node.

### Rules

- A tool node can only be connected to an agent's **Tools** output.
- A tool cannot lead to another node, because its result goes back to the agent. Connect the next step to the agent's **Done** output, or put a chain of steps in another workflow and use **Run Workflow** as the tool.
- Loops, triggers and nodes that pause the run, such as **Wait**, cannot be tools.
- Results longer than 20,000 characters are cut short before the agent reads them.

## Memory

With a **Memory key**, the agent saves the conversation in project storage and reads it back the next time a run uses the same key. Use a value that names the conversation, such as a chat or user ID:

```text
telegram-{{ trigger.message.chat.id }}
```

The memory keeps the user's messages and the agent's answers, not the tool calls in between. It keeps the most recent **Messages to remember**. You can see and delete it on the project's **Storage** page, under keys that start with `ai_agent:memory:`.

## Testing

**Test** on the AI Agent node calls the model and its tools for real. A Gmail tool sends the email, for example.

Testing a tool node on its own fails at `fromAI()`, since no agent passes it a value. Give `fromAI()` a default to test the node, such as `fromAI("to", "", "string", "me@example.com")`.

## Good to know

- The model must support tool calling. Most current models from OpenAI, Anthropic, Google, Mistral and Groq do. For Ollama, pick a model marked for tools.
- Each round of tool calls is one step. When the agent uses all of **Max steps** without an answer, the node fails.
- The agent calls tools one at a time, in the order the model asked for them.
- Image files are sent base64 encoded in a request of at most 5 MB.
