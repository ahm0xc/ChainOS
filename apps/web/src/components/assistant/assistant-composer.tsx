import { StopIcon } from "@solar-icons/react/bold/stop";
import { ArrowUpIcon } from "@solar-icons/react/outline/arrow-up";
import { useImperativeHandle, useRef, useState } from "react";
import type { Ref } from "react";

import { Link } from "~/components/app/link";
import { Button } from "~/components/ui/button";
import { limitReached } from "~/lib/assistant/chat-state";
import type { AssistantUsage, ContextItem } from "~/lib/assistant/types";
import { contextKey } from "~/lib/assistant/viewing";

import { ContextChip } from "./context-chip";
import { useViewingContext } from "./use-viewing-context";

const maxChars = 8000;

export type ComposerHandle = { fill: (text: string) => void };

function UsageLine({ usage, billing }: { usage: AssistantUsage | null; billing: boolean }) {
  if (!usage || usage.limit === null) return <span />;
  if (!limitReached(usage)) {
    return (
      <span className="text-fg-muted text-[12px]/4 tabular-nums">
        {usage.used} of {usage.limit} messages today
      </span>
    );
  }
  return (
    <span className="text-fg-tertiary text-[12px]/4">
      You have used today’s {usage.limit} messages.{" "}
      {billing ? (
        <Link
          to="/settings/billing"
          className="text-brand-strong underline-offset-4 hover:underline"
        >
          Upgrade for more
        </Link>
      ) : null}
    </span>
  );
}

export function AssistantComposer({
  usage,
  billing,
  streaming,
  ref,
  onSend,
  onStop,
}: {
  usage: AssistantUsage | null;
  billing: boolean;
  streaming: boolean;
  ref: Ref<ComposerHandle>;
  onSend: (text: string, context: ContextItem[]) => void;
  onStop: () => void;
}) {
  const viewing = useViewingContext();
  const [removed, setRemoved] = useState<string[]>([]);
  const composing = useRef(false);
  const draft = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({
    fill: (text) => {
      if (!draft.current) return;
      draft.current.value = text;
      draft.current.focus();
    },
  }));
  const viewingKeys = viewing.map(contextKey);
  const stillRemoved = removed.filter((key) => viewingKeys.includes(key));
  if (stillRemoved.length !== removed.length) setRemoved(stillRemoved);

  const attached = viewing.filter((item) => !stillRemoved.includes(contextKey(item)));
  const blocked = limitReached(usage);

  function submit() {
    const field = draft.current;
    const text = field?.value.trim() ?? "";
    if (!field || !text || streaming || blocked) return;
    onSend(text, attached);
    field.value = "";
  }

  return (
    <div className="shrink-0 px-3 pb-3">
      <div className="border-edge-field bg-surface-field shadow-field focus-within:border-edge-checkbox-hover focus-within:ring-ring/15 flex flex-col rounded-[10px] border-[0.5px] transition-[border-color,box-shadow] focus-within:ring-[3px]">
        {attached.length > 0 ? (
          <div className="flex flex-wrap gap-1 px-2 pt-2">
            {attached.map((item) => (
              <ContextChip
                key={contextKey(item)}
                item={item}
                onRemove={() => setRemoved((current) => [...current, contextKey(item)])}
              />
            ))}
          </div>
        ) : null}
        <textarea
          ref={draft}
          aria-label="Message the assistant"
          placeholder={
            blocked ? "Come back tomorrow for more messages" : "Ask or describe a workflow"
          }
          maxLength={maxChars}
          rows={1}
          disabled={blocked}
          className="text-fg-primary placeholder:text-fg-faint field-sizing-content max-h-40 min-h-9 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-base/5 tracking-[-0.005em] outline-none disabled:cursor-not-allowed md:text-[13px]/5"
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.shiftKey || composing.current) return;
            event.preventDefault();
            submit();
          }}
        />
        <div className="flex min-h-9 items-center justify-between gap-2 py-1 pr-1 pl-3">
          <UsageLine usage={usage} billing={billing} />
          {streaming ? (
            <Button variant="secondary" size="icon-sm" aria-label="Stop" onClick={onStop}>
              <StopIcon />
            </Button>
          ) : (
            <Button size="icon-sm" aria-label="Send" disabled={blocked} onClick={submit}>
              <ArrowUpIcon />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
