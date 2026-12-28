import { answerOutput } from "../openrouter/outputs.ts";
import { out } from "../output.ts";
import type { AgentConfig } from "./agent.ts";

const usageOutput = out.object(
  {
    promptTokens: out.nullable(out.number("The input tokens of every model call added up.", 1840)),
    completionTokens: out.nullable(
      out.number("The answer tokens of every model call added up.", 212),
    ),
    totalTokens: out.nullable(out.number("Input and answer tokens added up.", 2052)),
  },
  "How many tokens the agent used across all its steps. Empty when the server does not report it.",
);

const stepOutput = out.object(
  {
    tool: out.string("The key of the tool node the agent called.", "gmail_1"),
    args: out.nullable(out.record("The arguments the agent passed, read with fromAI().")),
    output: out.unknown("What the tool node returned."),
    error: out.nullable(out.string("Why the tool failed. Empty when it worked.")),
    approval: out.optional(
      out.object(
        {
          decision: out.string("approved or rejected.", "approved"),
          decidedBy: out.nullable(out.string("Who decided. Empty when nobody answered in time.")),
          via: out.string("Where the decision came from: app, mcp, api or timeout.", "app"),
          reason: out.nullable(out.string("The reason the person gave, if any.")),
          decidedAt: out.string("When the decision was made.", "2027-01-31T09:00:00.000Z"),
        },
        "The decision on this call. Only on tools that ask for approval.",
      ),
    ),
  },
  "One tool call.",
);

export function agentOutput(config: Pick<AgentConfig, "outputFormat" | "jsonSchema">) {
  return out.object(
    {
      text: out.string("The agent's final answer."),
      json: answerOutput(config),
      steps: out.list(stepOutput, "Every tool call the agent made, in order."),
      turns: out.number("How many times the agent asked the model.", 2),
      model: out.nullable(out.string("The model that answered.", "gpt-5-mini")),
      finishReason: out.nullable(out.string("Why the model stopped writing.", "stop")),
      usage: usageOutput,
      memory: out.nullable(
        out.object(
          {
            key: out.string("The memory key the conversation is saved under.", "chat-1042"),
            messages: out.number("How many messages the memory now holds.", 6),
          },
          "The saved conversation. Empty when Memory key is empty.",
        ),
      ),
    },
    "The agent's answer and the tools it used.",
  );
}
