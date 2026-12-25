import type { JsonValue } from "../../graph.ts";
import { exampleOfShape, out } from "../output.ts";
import type { AgentConfig } from "./agent.ts";
import { agentOutput } from "./outputs.ts";

const steps: JsonValue[] = [
  {
    tool: "http_1",
    args: { orderId: "10482" },
    output: { status: "shipped", carrier: "UPS", tracking: "1Z999AA10123456784" },
    error: null,
  },
  {
    tool: "gmail_1",
    args: { to: "dana@example.com", subject: "Your order has shipped" },
    output: { id: "18c2f4a9d1e7b3a0", threadId: "18c2f4a9d1e7b3a0" },
    error: null,
  },
];

const agentAnswer: { [key: string]: JsonValue } = {
  text: "Order #10482 shipped yesterday with UPS. I emailed the tracking link to dana@example.com.",
  json: null,
  steps,
  turns: 3,
  model: "gpt-5-mini",
  finishReason: "stop",
  usage: { promptTokens: 1840, completionTokens: 212, totalTokens: 2052 },
  memory: null,
};

export function agentSample(config: Pick<AgentConfig, "outputFormat" | "jsonSchema">): JsonValue {
  if (config.outputFormat === "text") return agentAnswer;
  const json = exampleOfShape(agentOutput(config).fields?.json ?? out.unknown());
  return { ...agentAnswer, text: JSON.stringify(json), json };
}
