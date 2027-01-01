import type { AssistantToolCall } from "~/lib/db/schema";

import type { MessageRow } from "./conversations";
import { userContent } from "./prompt";
import type { ProviderMessage } from "./provider";
import { loadToolName, needsApproval, shownArguments, toolNamed } from "./tools";
import type { MessageView, ToolCallStatus, ToolCallView } from "./types";

export function toProviderMessages(rows: MessageRow[]): ProviderMessage[] {
  return rows.map((row): ProviderMessage => {
    if (row.role === "user")
      return { role: "user", content: userContent(row.content, row.context) };
    if (row.role === "tool") {
      return { role: "tool", tool_call_id: row.toolCallId ?? "", content: row.content };
    }
    const calls = row.toolCalls ?? [];
    return {
      role: "assistant",
      content: row.content || null,
      ...(calls.length > 0 && {
        tool_calls: calls.map((call) => ({
          id: call.id,
          type: "function" as const,
          function: { name: call.name, arguments: call.arguments },
        })),
      }),
    };
  });
}

export function toCallView(call: AssistantToolCall, status: ToolCallStatus): ToolCallView {
  const tool = toolNamed(call.name);
  return {
    id: call.id,
    name: call.name,
    title: tool?.title ?? (call.name === loadToolName ? "Load more tools" : call.name),
    arguments: shownArguments(call.name, call.arguments),
    status,
    needsApproval: tool !== null && needsApproval(tool),
  };
}

export function toViews(rows: MessageRow[]): MessageView[] {
  const statuses = new Map(rows.map((row) => [row.toolCallId, row.toolStatus]));
  return rows.flatMap((row): MessageView[] => {
    if (row.role === "user") {
      return [{ id: row.id, role: "user", content: row.content, context: row.context ?? [] }];
    }
    if (row.role === "tool") return [];
    return [
      {
        id: row.id,
        role: "assistant",
        content: row.content,
        toolCalls: (row.toolCalls ?? []).map((call) =>
          toCallView(call, statuses.get(call.id) ?? "pending"),
        ),
      },
    ];
  });
}
