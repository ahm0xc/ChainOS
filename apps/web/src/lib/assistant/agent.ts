import type { AssistantToolCall, AssistantToolStatus } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import type { McpContext } from "~/lib/mcp/context";

import { assistantConfig, maxStepsPerRequest } from "./config";
import type { AssistantConfig } from "./config";
import {
  addMessage,
  createConversation,
  loadRows,
  setToolCalls,
  titleOf,
  touchConversation,
  unresolvedCalls,
} from "./conversations";
import type { MessageRow } from "./conversations";
import { toCallView, toProviderMessages } from "./messages";
import { systemPrompt, userContent } from "./prompt";
import { isAbort, streamCompletion } from "./provider";
import type { ProviderMessage, TokenUsage } from "./provider";
import {
  assistantContext,
  callTool,
  changesData,
  groupsOpenedBy,
  loadToolName,
  loadTools,
  needsApproval,
  providerToolsFor,
  storedArguments,
  toolNamed,
} from "./tools";
import type { ToolGroup } from "./tools";
import type { AssistantEvent, AssistantUsage, ContextItem } from "./types";
import { refundMessage } from "./usage";

type Emit = (event: AssistantEvent) => void;

type Session = {
  config: AssistantConfig | null;
  conversationId: string;
  history: ProviderMessage[];
  context: McpContext;
  emit: Emit;
  signal: AbortSignal;
  answered: boolean;
  loaded: Set<ToolGroup>;
  onUsage?: (usage: TokenUsage) => void;
};

const deniedText = "The user did not approve this action. Do not call it again unless they ask.";
const supersededText = "This action did not run because the user sent a new message first.";

async function run(session: Session, call: AssistantToolCall) {
  if (call.name === loadToolName) return loadTools(call.arguments);
  const tool = toolNamed(call.name);
  if (!tool) return { ok: false, content: `There is no tool named ${call.name}.` };
  return callTool(session.context, tool, call.arguments);
}

async function settle(
  session: Session,
  call: AssistantToolCall,
  verdict: "run" | "deny" | "superseded",
) {
  const tool = toolNamed(call.name);
  let status: AssistantToolStatus = "denied";
  let content = verdict === "deny" ? deniedText : supersededText;
  if (verdict === "run") {
    const result = await run(session, call);
    status = result.ok ? "success" : "error";
    content = result.content;
  }
  await addMessage({
    conversationId: session.conversationId,
    role: "tool",
    toolCallId: call.id,
    toolStatus: status,
    content,
  });
  session.history.push({ role: "tool", tool_call_id: call.id, content });
  session.emit({
    type: "tool_result",
    id: call.id,
    status,
    changed: status === "success" && tool !== null && changesData(tool),
  });
}

async function hideSecrets(messageId: string, calls: AssistantToolCall[]) {
  const hidden = calls.map((call) => ({
    ...call,
    arguments: storedArguments(call.name, call.arguments),
  }));
  if (hidden.some((call, index) => call.arguments !== calls[index]?.arguments)) {
    await setToolCalls(messageId, hidden);
  }
}

async function hideSettledSecrets(rows: { messageId: string; call: AssistantToolCall }[]) {
  const byMessage = new Map<string, AssistantToolCall[]>();
  for (const row of rows) {
    byMessage.set(row.messageId, [...(byMessage.get(row.messageId) ?? []), row.call]);
  }
  for (const [messageId, calls] of byMessage) await hideSecrets(messageId, calls);
}

async function answer(session: Session) {
  const { config } = session;
  if (!config) throw new Error("The assistant is not set up on this server.");

  for (let step = 0; step < maxStepsPerRequest; step++) {
    if (session.signal.aborted) return;
    const id = uuidv7();
    session.emit({ type: "assistant", id });

    let partial = "";
    const reply = await streamCompletion({
      config,
      messages: session.history,
      tools: providerToolsFor(session.loaded),
      signal: session.signal,
      onText: (delta) => {
        partial += delta;
        session.answered = true;
        session.emit({ type: "text", delta });
      },
    }).catch(async (error: unknown) => {
      if (partial.trim()) {
        await addMessage({
          id,
          conversationId: session.conversationId,
          role: "assistant",
          content: partial,
        });
      }
      throw error;
    });

    if (reply.usage) session.onUsage?.(reply.usage);
    const calls = reply.toolCalls.map((call) => ({
      id: call.id,
      name: call.function.name,
      arguments: call.function.arguments,
    }));
    await addMessage({
      id,
      conversationId: session.conversationId,
      role: "assistant",
      content: reply.content,
      toolCalls: calls.length > 0 ? calls : null,
    });
    session.answered = true;
    session.history.push({
      role: "assistant",
      content: reply.content || null,
      ...(reply.toolCalls.length > 0 && { tool_calls: reply.toolCalls }),
    });
    if (calls.length === 0) return;
    for (const call of calls) {
      for (const group of groupsOpenedBy(call)) session.loaded.add(group);
    }

    let waiting = false;
    for (const call of calls) {
      const tool = toolNamed(call.name);
      if (tool && needsApproval(tool)) {
        waiting = true;
        session.emit({ type: "tool_call", call: toCallView(call, "pending") });
        continue;
      }
      session.emit({ type: "tool_call", call: toCallView(call, "running") });
      await settle(session, call, "run");
    }
    if (waiting) return;
    await hideSecrets(id, calls);
  }

  session.emit({
    type: "notice",
    message: `The assistant paused after ${maxStepsPerRequest} steps. Send a message to let it continue.`,
  });
}

function sessionOf(
  userId: string,
  conversationId: string,
  rows: MessageRow[],
  emit: Emit,
  signal: AbortSignal,
  config: AssistantConfig | null,
  onUsage?: (usage: TokenUsage) => void,
): Session {
  return {
    config,
    onUsage,
    conversationId,
    history: [{ role: "system", content: systemPrompt() }, ...toProviderMessages(rows)],
    context: assistantContext(userId),
    emit,
    signal,
    answered: false,
    loaded: new Set(
      rows.flatMap((row) => row.toolCalls ?? []).flatMap((call) => groupsOpenedBy(call)),
    ),
  };
}

export async function sendMessage({
  userId,
  conversation,
  text,
  context,
  usage,
  emit,
  signal,
  config = assistantConfig,
  onUsage,
}: {
  userId: string;
  conversation: { id: string; title: string } | null;
  text: string;
  context: ContextItem[];
  usage: AssistantUsage;
  emit: Emit;
  signal: AbortSignal;
  config?: AssistantConfig | null;
  onUsage?: (usage: TokenUsage) => void;
}) {
  const current = conversation ?? (await createConversation(userId, titleOf(text)));
  emit({ type: "conversation", id: current.id, title: current.title });
  emit({ type: "usage", usage });

  const rows = conversation ? await loadRows(current.id) : [];
  const session = sessionOf(userId, current.id, rows, emit, signal, config, onUsage);
  const unresolved = unresolvedCalls(rows);
  for (const { call } of unresolved) await settle(session, call, "superseded");
  await hideSettledSecrets(unresolved);

  await addMessage({
    conversationId: current.id,
    role: "user",
    content: text,
    context: context.length > 0 ? context : null,
  });
  await touchConversation(current.id);
  session.history.push({ role: "user", content: userContent(text, context) });

  try {
    await answer(session);
  } catch (error) {
    if (!session.answered && !isAbort(error)) {
      await refundMessage(userId);
      emit({ type: "usage", usage: { ...usage, used: Math.max(usage.used - 1, 0) } });
    }
    throw error;
  }
}

export async function sendDecision({
  userId,
  conversationId,
  decisions,
  emit,
  signal,
  config = assistantConfig,
  onUsage,
}: {
  userId: string;
  conversationId: string;
  decisions: Record<string, "approve" | "deny">;
  emit: Emit;
  signal: AbortSignal;
  config?: AssistantConfig | null;
  onUsage?: (usage: TokenUsage) => void;
}) {
  const rows = await loadRows(conversationId);
  const unresolved = unresolvedCalls(rows);
  if (unresolved.length === 0) {
    emit({ type: "error", message: "Nothing is waiting for your approval." });
    return;
  }
  const session = sessionOf(userId, conversationId, rows, emit, signal, config, onUsage);
  await touchConversation(conversationId);
  for (const { call } of unresolved) {
    await settle(session, call, decisions[call.id] === "approve" ? "run" : "deny");
  }
  await hideSettledSecrets(unresolved);
  await answer(session);
}
