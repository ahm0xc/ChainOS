import type {
  AssistantEvent,
  AssistantUsage,
  ContextItem,
  MessageView,
  ToolCallStatus,
  ToolCallView,
} from "./types";

export type ChatState = {
  conversationId: string | null;
  title: string | null;
  messages: MessageView[];
  usage: AssistantUsage | null;
  error: string | null;
  notice: string | null;
};

export const emptyChat: ChatState = {
  conversationId: null,
  title: null,
  messages: [],
  usage: null,
  error: null,
  notice: null,
};

type AssistantMessage = Extract<MessageView, { role: "assistant" }>;

function withLastAssistant(
  state: ChatState,
  change: (message: AssistantMessage) => AssistantMessage,
): ChatState {
  const last = state.messages.at(-1);
  const current: AssistantMessage =
    last?.role === "assistant"
      ? last
      : { id: `local-${state.messages.length}`, role: "assistant", content: "", toolCalls: [] };
  const kept = last?.role === "assistant" ? state.messages.slice(0, -1) : state.messages;
  return { ...state, messages: [...kept, change(current)] };
}

export function withCallStatuses(
  state: ChatState,
  statusOf: (call: ToolCallView) => ToolCallStatus,
): ChatState {
  return {
    ...state,
    messages: state.messages.map((message) =>
      message.role === "assistant"
        ? {
            ...message,
            toolCalls: message.toolCalls.map((call) => ({ ...call, status: statusOf(call) })),
          }
        : message,
    ),
  };
}

export function withUserMessage(state: ChatState, text: string, context: ContextItem[]): ChatState {
  const settled = withCallStatuses(state, (call) =>
    call.status === "pending" ? "denied" : call.status,
  );
  return {
    ...settled,
    error: null,
    notice: null,
    messages: [
      ...settled.messages,
      { id: `local-${settled.messages.length}`, role: "user", content: text, context },
    ],
  };
}

export function applyEvent(state: ChatState, event: AssistantEvent): ChatState {
  if (event.type === "conversation") {
    return { ...state, conversationId: event.id, title: event.title };
  }
  if (event.type === "usage") return { ...state, usage: event.usage };
  if (event.type === "assistant") {
    return {
      ...state,
      messages: [
        ...state.messages,
        { id: event.id, role: "assistant", content: "", toolCalls: [] },
      ],
    };
  }
  if (event.type === "text") {
    return withLastAssistant(state, (message) => ({
      ...message,
      content: message.content + event.delta,
    }));
  }
  if (event.type === "tool_call") {
    return withLastAssistant(state, (message) => ({
      ...message,
      toolCalls: [...message.toolCalls.filter((call) => call.id !== event.call.id), event.call],
    }));
  }
  if (event.type === "tool_result") {
    return withCallStatuses(state, (call) => (call.id === event.id ? event.status : call.status));
  }
  if (event.type === "notice") return { ...state, notice: event.message };
  return { ...state, error: event.message };
}

export function isWaiting(call: ToolCallView) {
  return call.status === "pending" && call.needsApproval;
}

export function waitingCalls(state: ChatState) {
  return state.messages.flatMap((message) =>
    message.role === "assistant" ? message.toolCalls.filter(isWaiting) : [],
  );
}

export function limitReached(usage: AssistantUsage | null) {
  return usage !== null && usage.limit !== null && usage.used >= usage.limit;
}
