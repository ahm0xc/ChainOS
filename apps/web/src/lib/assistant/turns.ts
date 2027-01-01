import { isWaiting } from "./chat-state";
import type { MessageView, ToolCallView } from "./types";

type UserMessage = Extract<MessageView, { role: "user" }>;
type AssistantMessage = Extract<MessageView, { role: "assistant" }>;

export type TurnStep = { id: string; content: string; calls: ToolCallView[] };

export type AssistantTurn = {
  role: "assistant";
  id: string;
  steps: TurnStep[];
  answer: string;
  waiting: ToolCallView[];
};

export type Turn = { role: "user"; id: string; message: UserMessage } | AssistantTurn;

function toAssistantTurn(id: string, messages: AssistantMessage[]): AssistantTurn {
  const calls = messages.flatMap((message) => message.toolCalls);
  const waiting = calls.filter(isWaiting);
  if (waiting.length === calls.length) {
    const answer = messages
      .map((message) => message.content)
      .filter((content) => content.trim())
      .join("\n\n");
    return { role: "assistant", id, steps: [], answer, waiting };
  }

  // The text written beside a call that needs approval explains what is being approved, so it stays in view with the card.
  const last = messages.at(-1);
  const spoken =
    last && (last.toolCalls.length === 0 || last.toolCalls.some(isWaiting)) ? last : null;
  const steps = messages
    .map((message) => ({
      id: message.id,
      content: message === spoken ? "" : message.content,
      calls: message.toolCalls.filter((call) => !isWaiting(call)),
    }))
    .filter((step) => step.content.trim() || step.calls.length > 0);
  return { role: "assistant", id, steps, answer: spoken?.content ?? "", waiting };
}

export function toTurns(messages: MessageView[]): Turn[] {
  const turns: Turn[] = [];
  let group: AssistantMessage[] = [];
  const closeGroup = () => {
    const first = group[0];
    if (first) turns.push(toAssistantTurn(first.id, group));
    group = [];
  };
  for (const message of messages) {
    if (message.role === "assistant") {
      group.push(message);
      continue;
    }
    closeGroup();
    turns.push({ role: "user", id: message.id, message });
  }
  closeGroup();
  return turns;
}

export function stepsSummary(turn: AssistantTurn, live: boolean) {
  const calls = turn.steps.flatMap((step) => step.calls);
  const countOf = (status: ToolCallView["status"]) =>
    calls.filter((call) => call.status === status).length;
  const count = `${calls.length} ${calls.length === 1 ? "step" : "steps"}`;
  const running = calls.find((call) => call.status === "running");

  let label = `Worked through ${count}`;
  if (turn.waiting.length > 0) label = `Paused after ${count}`;
  else if (live) label = running?.title ?? (turn.answer.trim() ? "Writing" : "Thinking");

  return { label, failed: countOf("error"), denied: countOf("denied") };
}
