import type { MascotMood } from "~/components/ui/chainos-mascot-moods";

import { waitingCalls } from "./chat-state";
import type { ChatState } from "./chat-state";

export type AssistantStatus = "idle" | "streaming" | "loading";

function lastAnswer(chat: ChatState) {
  const last = chat.messages.at(-1);
  return last?.role === "assistant" ? last : null;
}

function finishedCleanly(chat: ChatState) {
  const lastQuestion = chat.messages.map((message) => message.role).lastIndexOf("user");
  return chat.messages
    .slice(lastQuestion + 1)
    .every(
      (message) =>
        message.role === "user" || message.toolCalls.every((call) => call.status === "success"),
    );
}

export function assistantMood(
  chat: ChatState,
  status: AssistantStatus,
  justFinished: boolean,
): MascotMood {
  if (status === "loading") return "searching";
  if (waitingCalls(chat).length > 0) return "waiting";
  if (status === "streaming") {
    const answer = lastAnswer(chat);
    const busy = answer?.toolCalls.some((call) => call.status === "running");
    return busy || answer?.content.trim() ? "working" : "thinking";
  }
  if (chat.error) return "error";
  return justFinished && lastAnswer(chat) && finishedCleanly(chat) ? "success" : "idle";
}
