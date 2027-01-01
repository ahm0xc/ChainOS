import { ShieldWarningIcon } from "@solar-icons/react/bold/shield-warning";
import { useEffect, useLayoutEffect, useRef } from "react";

import { Button } from "~/components/ui/button";
import { Markdown } from "~/components/ui/markdown";
import { toTurns } from "~/lib/assistant/turns";
import type { AssistantTurn } from "~/lib/assistant/turns";
import type { MessageView, ToolCallView } from "~/lib/assistant/types";

import { AssistantSteps, CallArguments } from "./assistant-steps";
import { ContextChip } from "./context-chip";

type Decision = "approve" | "deny";

function ApprovalCard({
  calls,
  onDecide,
}: {
  calls: ToolCallView[];
  onDecide: (decisions: Record<string, Decision>) => void;
}) {
  const everyCall = (decision: Decision) =>
    Object.fromEntries(calls.map((call) => [call.id, decision]));

  return (
    <div className="border-edge-card bg-surface-card shadow-card flex flex-col gap-2.5 rounded-[10px] border-[0.5px] p-3">
      <div className="text-fg-primary flex items-center gap-1.5 text-[13px]/5 font-medium tracking-[-0.01em]">
        <ShieldWarningIcon className="text-status-pending size-4 shrink-0" />
        {calls.length === 1 ? "Approve this action?" : `Approve these ${calls.length} actions?`}
      </div>
      {calls.map((call) => (
        <div key={call.id} className="flex min-w-0 flex-col gap-1.5">
          <span className="text-fg-secondary text-[13px]/5">{call.title}</span>
          <CallArguments call={call} />
        </div>
      ))}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={() => onDecide(everyCall("deny"))}>
          Deny
        </Button>
        <Button variant="secondary" size="sm" onClick={() => onDecide(everyCall("approve"))}>
          Approve
        </Button>
      </div>
    </div>
  );
}

function UserMessage({ message }: { message: Extract<MessageView, { role: "user" }> }) {
  return (
    <div className="flex flex-col items-end gap-1.5">
      {message.context.length > 0 ? (
        <div className="flex max-w-full flex-wrap justify-end gap-1">
          {message.context.map((item) => (
            <ContextChip key={`${item.kind}:${item.id}`} item={item} />
          ))}
        </div>
      ) : null}
      <div className="bg-surface-raised text-fg-primary max-w-[90%] rounded-[10px] px-3 py-2 text-[13px]/5 tracking-[-0.005em] break-words whitespace-pre-wrap">
        {message.content}
      </div>
    </div>
  );
}

function AssistantReply({
  turn,
  live,
  onDecide,
  onOpenSteps,
}: {
  turn: AssistantTurn;
  live: boolean;
  onDecide: (decisions: Record<string, Decision>) => void;
  onOpenSteps: () => void;
}) {
  const hasSteps = turn.steps.length > 0;
  if (!hasSteps && !turn.answer.trim() && turn.waiting.length === 0) return null;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {hasSteps ? <AssistantSteps turn={turn} live={live} onOpen={onOpenSteps} /> : null}
      <Markdown>{turn.answer}</Markdown>
      {turn.waiting.length > 0 ? <ApprovalCard calls={turn.waiting} onDecide={onDecide} /> : null}
    </div>
  );
}

export function AssistantMessages({
  messages,
  thinking,
  error,
  notice,
  onDecide,
}: {
  messages: MessageView[];
  thinking: boolean;
  error: string | null;
  notice: string | null;
  onDecide: (decisions: Record<string, Decision>) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const lastTop = useRef(0);
  const turns = toTurns(messages);
  const last = turns.at(-1);
  const sentCount = messages.filter((message) => message.role === "user").length;
  const waiting = turns.some((turn) => turn.role === "assistant" && turn.waiting.length > 0);
  const awaitingFirstStep =
    thinking &&
    (last?.role !== "assistant" ||
      (last.steps.length === 0 && !last.answer.trim() && last.waiting.length === 0));

  // Following the end would push the header that was just clicked out of view. While an answer streams or a call waits for approval, the end is what matters.
  const holdPlace = () => {
    if (!thinking && !waiting) pinned.current = false;
  };

  useLayoutEffect(() => {
    const box = scroller.current;
    if (!box) return;
    pinned.current = true;
    box.scrollTop = box.scrollHeight;
  }, [sentCount]);

  // The list grows while an answer streams in and when Markdown or a tool row changes height after render, so the size is watched instead of the message list.
  useEffect(() => {
    const box = scroller.current;
    const inner = content.current;
    if (!box || !inner) return;
    const follow = new ResizeObserver(() => {
      if (pinned.current) box.scrollTop = box.scrollHeight;
    });
    follow.observe(box);
    follow.observe(inner);
    return () => follow.disconnect();
  }, []);

  return (
    <div
      ref={scroller}
      className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
      onScroll={(event) => {
        const box = event.currentTarget;
        const fromEnd = box.scrollHeight - box.scrollTop - box.clientHeight;
        // Only a move upward lets go of the end. Growth leaves scrollTop alone and following only moves it down.
        if (fromEnd < 24) pinned.current = true;
        else if (box.scrollTop < lastTop.current) pinned.current = false;
        lastTop.current = box.scrollTop;
      }}
    >
      <span role="status" className="sr-only">
        {waiting ? "Waiting for your approval" : thinking ? "The assistant is working" : ""}
      </span>
      <div ref={content} className="flex flex-col gap-4 px-4 py-4">
        {turns.map((turn) =>
          turn.role === "user" ? (
            <UserMessage key={turn.id} message={turn.message} />
          ) : (
            <AssistantReply
              key={turn.id}
              turn={turn}
              live={thinking && turn === last}
              onDecide={onDecide}
              onOpenSteps={holdPlace}
            />
          ),
        )}
        {awaitingFirstStep ? (
          <div className="text-fg-tertiary flex h-6 items-center text-[12px]/4 font-medium">
            <span className="shimmer">Thinking</span>
          </div>
        ) : null}
        {notice ? <p className="text-fg-tertiary text-[12px]/4">{notice}</p> : null}
        {error ? (
          <p role="alert" className="text-status-down text-[12px]/4">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
