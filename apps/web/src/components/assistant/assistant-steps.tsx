import { CheckCircleIcon } from "@solar-icons/react/bold/check-circle";
import { CloseCircleIcon } from "@solar-icons/react/bold/close-circle";
import { DangerCircleIcon } from "@solar-icons/react/bold/danger-circle";
import { AltArrowRightIcon } from "@solar-icons/react/outline/alt-arrow-right";
import { cn } from "cn";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "~/components/ui/collapsible";
import { Markdown } from "~/components/ui/markdown";
import { Spinner } from "~/components/ui/spinner";
import { stepsSummary } from "~/lib/assistant/turns";
import type { AssistantTurn } from "~/lib/assistant/turns";
import type { ToolCallView } from "~/lib/assistant/types";

const statusLabels: Record<ToolCallView["status"], string> = {
  pending: "Did not finish",
  running: "Working",
  success: "Done",
  error: "Failed",
  denied: "Not run",
};

const rowClass =
  "text-fg-tertiary hover:text-fg-secondary focus-visible:outline-ring flex h-6 max-w-full cursor-pointer items-center gap-1.5 rounded-[6px] text-[12px]/4 font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-default";

const arrowClass =
  "text-fg-faint ease-out-expo size-3 shrink-0 transition-transform duration-250 motion-reduce:transition-none";

function CallStatusIcon({ status }: { status: ToolCallView["status"] }) {
  if (status === "running") return <Spinner className="size-3.5" />;
  if (status === "success") return <CheckCircleIcon className="text-status-live size-3.5" />;
  if (status === "error") return <DangerCircleIcon className="text-status-down size-3.5" />;
  return <CloseCircleIcon className="text-fg-muted size-3.5" />;
}

function hasArguments(call: ToolCallView) {
  return Object.keys(call.arguments).length > 0;
}

export function CallArguments({ call }: { call: ToolCallView }) {
  if (!hasArguments(call)) return null;
  return (
    <pre className="border-edge-card bg-surface-well text-fg-secondary max-h-40 overflow-auto rounded-[7px] border-[0.5px] p-2 font-mono text-[12px]/4 break-words whitespace-pre-wrap">
      {JSON.stringify(call.arguments, null, 2)}
    </pre>
  );
}

function ToolCallRow({ call }: { call: ToolCallView }) {
  return (
    <Collapsible className="min-w-0">
      <CollapsibleTrigger disabled={!hasArguments(call)} className={cn("group/call", rowClass)}>
        <CallStatusIcon status={call.status} />
        <span className="truncate">{call.title}</span>
        <span className="sr-only">{statusLabels[call.status]}</span>
        {hasArguments(call) ? (
          <AltArrowRightIcon className={cn(arrowClass, "group-data-panel-open/call:rotate-90")} />
        ) : null}
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1 pb-1.5">
        <CallArguments call={call} />
      </CollapsibleContent>
    </Collapsible>
  );
}

export function AssistantSteps({
  turn,
  live,
  onOpen,
}: {
  turn: AssistantTurn;
  live: boolean;
  onOpen: () => void;
}) {
  const { label, failed, denied } = stepsSummary(turn, live);
  const working = live && turn.waiting.length === 0;

  return (
    <Collapsible
      className="min-w-0"
      onOpenChange={(open) => {
        if (open) onOpen();
      }}
    >
      <CollapsibleTrigger className={cn("group/steps", rowClass)}>
        <span
          key={label}
          className={cn(
            "truncate transition-[opacity,filter] duration-200 ease-out-expo motion-safe:starting:blur-[2px] starting:opacity-0",
            working && "shimmer",
          )}
        >
          {label}
        </span>
        {failed > 0 ? (
          <span className="text-status-down flex shrink-0 items-center gap-1">
            <DangerCircleIcon className="size-3.5" />
            {failed} failed
          </span>
        ) : null}
        {denied > 0 ? (
          <span className="text-fg-muted flex shrink-0 items-center gap-1">
            <CloseCircleIcon className="size-3.5" />
            {denied} not run
          </span>
        ) : null}
        <AltArrowRightIcon className={cn(arrowClass, "group-data-panel-open/steps:rotate-90")} />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1.5 pb-1">
        <div className="border-edge-tree ml-1 flex min-w-0 flex-col gap-1 border-l-[0.5px] pr-1 pl-3">
          {turn.steps.map((step) => (
            <div key={step.id} className="flex min-w-0 flex-col gap-1">
              <Markdown className="text-fg-tertiary">{step.content}</Markdown>
              {step.calls.map((call) => (
                <ToolCallRow key={call.id} call={call} />
              ))}
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}
