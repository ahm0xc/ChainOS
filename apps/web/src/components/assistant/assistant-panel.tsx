import { CloseIcon } from "@solar-icons/react/outline/close";
import { HistoryIcon } from "@solar-icons/react/outline/history";
import { PenNewSquareIcon } from "@solar-icons/react/outline/pen-new-square";
import { useRouteContext } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { ChainosMascot } from "~/components/ui/chainos-mascot";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "~/components/ui/sheet";
import { SidebarPanel } from "~/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { useMediaQuery } from "~/hooks/use-media-query";

import { AssistantComposer } from "./assistant-composer";
import type { ComposerHandle } from "./assistant-composer";
import { AssistantHistory } from "./assistant-history";
import { AssistantMessages } from "./assistant-messages";
import { useAssistant } from "./assistant-provider";

const panelWidth = { "--sidebar-panel-width": "26.5rem" } as CSSProperties;

const starters = [
  "What failed in my runs recently, and why?",
  "Explain what this workflow does, step by step.",
  "Build a workflow that posts new form answers to Discord.",
];

function HeaderButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            className="text-fg-tertiary"
            onClick={onClick}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

function AssistantChat() {
  const assistant = useAssistant();
  const billing = useRouteContext({
    from: "/(app)",
    select: (context) => context.billing.enabled,
  });
  const [historyOpen, setHistoryOpen] = useState(false);
  const composer = useRef<ComposerHandle>(null);
  const { chat, status, mood, open } = assistant;
  const empty = chat.messages.length === 0 && status !== "loading";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-edge flex h-12 shrink-0 items-center gap-2 border-b-[0.5px] pr-2 pl-3">
        <ChainosMascot mood={mood} size={28} crop="head" animated={open} aria-hidden />
        <span className="text-fg-primary min-w-0 flex-1 truncate text-[13px]/5 font-medium tracking-[-0.01em]">
          {chat.title ?? "Assistant"}
        </span>
        <HeaderButton label="New chat" onClick={assistant.newChat}>
          <PenNewSquareIcon />
        </HeaderButton>
        <HeaderButton label="History" onClick={() => setHistoryOpen(true)}>
          <HistoryIcon />
        </HeaderButton>
        <HeaderButton label="Close" onClick={() => assistant.setOpen(false)}>
          <CloseIcon />
        </HeaderButton>
      </header>
      {status === "loading" ? (
        <div role="status" className="flex flex-1 items-center justify-center">
          <ChainosMascot mood="searching" size={112} animated={open} aria-hidden />
          <span className="sr-only">Opening the conversation</span>
        </div>
      ) : null}
      {empty ? (
        <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
          <div className="flex min-h-36 flex-1 items-center justify-center">
            <ChainosMascot
              mood={mood === "idle" ? "wave" : mood}
              size={144}
              animated={open}
              interactive={open}
              aria-hidden
            />
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-fg-primary text-[14px]/5 font-medium tracking-[-0.01em]">
              What do you want to get done?
            </span>
            <span className="text-fg-tertiary text-[13px]/5 text-pretty">
              The assistant can read, build, test and fix your workflows. It asks before it
              publishes, deletes, or touches secrets, plugins and public templates.
            </span>
          </div>
          <div className="flex flex-col items-start gap-1.5">
            {starters.map((starter) => (
              <Button
                key={starter}
                variant="outline"
                size="sm"
                className="h-auto max-w-full py-1.5 text-left font-normal whitespace-normal"
                onClick={() => composer.current?.fill(starter)}
              >
                {starter}
              </Button>
            ))}
          </div>
          {chat.error ? (
            <p role="alert" className="text-status-down text-[12px]/4">
              {chat.error}
            </p>
          ) : null}
        </div>
      ) : null}
      {!empty && status !== "loading" ? (
        <AssistantMessages
          messages={chat.messages}
          thinking={status === "streaming"}
          error={chat.error}
          notice={chat.notice}
          onDecide={assistant.decide}
        />
      ) : null}
      <AssistantComposer
        usage={chat.usage}
        billing={billing}
        streaming={status === "streaming"}
        ref={composer}
        onSend={assistant.send}
        onStop={assistant.stop}
      />
      <AssistantHistory
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        currentId={chat.conversationId}
        onPick={assistant.openConversation}
        onDeleted={(conversationId) => {
          if (conversationId === chat.conversationId) assistant.newChat();
        }}
      />
    </div>
  );
}

export function AssistantPanel({ variant = "floating" }: { variant?: "floating" | "flush" }) {
  const assistant = useAssistant();
  const wide = useMediaQuery("(min-width: 1024px)");
  if (!assistant.enabled) return null;

  if (!wide) {
    return (
      <Sheet open={assistant.open} onOpenChange={assistant.setOpen}>
        <SheetContent
          side="right"
          showCloseButton={false}
          className="data-[side=right]:w-[calc(100%-1rem)] data-[side=right]:sm:max-w-md"
        >
          <SheetTitle className="sr-only">Assistant</SheetTitle>
          <SheetDescription className="sr-only">
            Chat with the assistant about your workflows.
          </SheetDescription>
          <AssistantChat />
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <SidebarPanel
      open={assistant.open}
      variant={variant}
      style={panelWidth}
      aria-label="Assistant"
      className="overflow-hidden"
    >
      <AssistantChat />
    </SidebarPanel>
  );
}
