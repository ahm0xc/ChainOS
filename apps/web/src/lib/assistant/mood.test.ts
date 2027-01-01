import { expect, test } from "bun:test";

import { emptyChat } from "./chat-state";
import type { ChatState } from "./chat-state";
import { assistantMood } from "./mood";
import type { MessageView, ToolCallStatus } from "./types";

const question: MessageView = { id: "q", role: "user", content: "Fix it", context: [] };

function answer(content: string, status?: ToolCallStatus, needsApproval = false): MessageView {
  const toolCalls = status
    ? [{ id: "c", name: "tool", title: "Tool", arguments: {}, status, needsApproval }]
    : [];
  return { id: "a", role: "assistant", content, toolCalls };
}

function chatOf(messages: MessageView[], error: string | null = null): ChatState {
  return { ...emptyChat, messages, error };
}

test("an untouched chat is idle and an opening one is searching", () => {
  expect(assistantMood(emptyChat, "idle", false)).toBe("idle");
  expect(assistantMood(emptyChat, "loading", false)).toBe("searching");
});

test("a streaming answer thinks until it writes or runs a tool", () => {
  expect(assistantMood(chatOf([question]), "streaming", false)).toBe("thinking");
  expect(assistantMood(chatOf([question, answer("")]), "streaming", false)).toBe("thinking");
  expect(assistantMood(chatOf([question, answer("Here")]), "streaming", false)).toBe("working");
  expect(assistantMood(chatOf([question, answer("", "running")]), "streaming", false)).toBe(
    "working",
  );
});

test("a call that needs approval waits, also after the stream ends", () => {
  const chat = chatOf([question, answer("May I?", "pending", true)]);
  expect(assistantMood(chat, "streaming", false)).toBe("waiting");
  expect(assistantMood(chat, "idle", true)).toBe("waiting");
});

test("an error shows until the next message is sent", () => {
  expect(assistantMood(chatOf([question], "Offline"), "idle", false)).toBe("error");
  expect(assistantMood(chatOf([question], "Offline"), "idle", true)).toBe("error");
});

test("only an answer whose steps all worked is celebrated", () => {
  expect(assistantMood(chatOf([question, answer("Done")]), "idle", true)).toBe("success");
  expect(assistantMood(chatOf([question, answer("Done", "success")]), "idle", true)).toBe(
    "success",
  );
  expect(assistantMood(chatOf([question, answer("Hm", "error")]), "idle", true)).toBe("idle");
  expect(assistantMood(chatOf([question, answer("Ok", "denied")]), "idle", true)).toBe("idle");
  expect(assistantMood(chatOf([question, answer("Done")]), "idle", false)).toBe("idle");
});
