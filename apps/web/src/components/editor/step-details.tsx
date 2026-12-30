import type { JsonValue } from "@repo/engine/graph";

import { Badge } from "~/components/ui/badge";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "~/components/ui/code-block";
import { useHighlightedCode } from "~/hooks/use-highlighted-code";
import { formatDateTime, formatDuration } from "~/lib/format";
import type { StepApproval, StepAttempt, StepView } from "~/lib/runs/types";

const highlightLimit = 20_000;
const displayLimit = 200_000;

function jsonTextOf(value: JsonValue) {
  const text = JSON.stringify(value, null, 2) ?? "null";
  return text.length > displayLimit ? `${text.slice(0, displayLimit)}\n…` : text;
}

function HighlightedJson({ code }: { code: string }) {
  const lines = useHighlightedCode(code, "json");
  return lines.map((line, index) => <CodeBlockLine key={index}>{line}</CodeBlockLine>);
}

export function JsonBlock({ title, value }: { title: string; value: JsonValue }) {
  const code = jsonTextOf(value);

  return (
    <CodeBlock size="sm">
      <CodeBlockHeader>
        <CodeBlockTitle>{title}</CodeBlockTitle>
        <CodeBlockActions>
          <CodeBlockCopyButton value={code} />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent className="max-h-80">
        {code.length <= highlightLimit ? <HighlightedJson code={code} /> : code}
      </CodeBlockContent>
    </CodeBlock>
  );
}

export function ErrorBlock({ message }: { message: string }) {
  return (
    <CodeBlock size="sm" variant="destructive">
      <CodeBlockHeader>
        <CodeBlockTitle>Error</CodeBlockTitle>
      </CodeBlockHeader>
      <CodeBlockContent wrap className="max-h-60">
        {message}
      </CodeBlockContent>
    </CodeBlock>
  );
}

const approvalSources: Record<string, string> = {
  app: "in the app",
  mcp: "through the MCP server",
  api: "over the API",
};

function approvalSummaryOf(approval: StepApproval) {
  const time = formatDateTime(approval.decidedAt);
  if (approval.via === "timeout") return `Nobody answered by ${time}, so the call was rejected.`;
  const decision = approval.decision === "approved" ? "Approved" : "Rejected";
  const source = approvalSources[approval.via];
  return `${decision} by ${approval.decidedBy ?? "someone"} on ${time}${source ? `, ${source}` : ""}.`;
}

function ApprovalNote({ approval }: { approval: StepApproval }) {
  return (
    <div className="border-edge-card bg-surface-card flex flex-col gap-0.5 rounded-[10px] border-[0.5px] px-3 py-2.5">
      <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
        {approvalSummaryOf(approval)}
      </span>
      {approval.reason ? (
        <span className="text-fg-secondary text-[13px]/5 tracking-[-0.005em]">
          Reason: {approval.reason}
        </span>
      ) : null}
      <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
        The agent asked on {formatDateTime(approval.requestedAt)}.
      </span>
    </div>
  );
}

function waitNoteOf(attempt: StepAttempt) {
  if (attempt.waitMs === null) return null;
  const wait = formatDuration(attempt.waitMs);
  return attempt.retryAfter
    ? `Waited ${wait} before the next try, as the service asked.`
    : `Waited ${wait} before the next try.`;
}

export function AttemptList({ attempts }: { attempts: StepAttempt[] }) {
  return (
    <ol className="border-edge-card bg-surface-card divide-edge-card flex flex-col divide-y-[0.5px] rounded-[10px] border-[0.5px]">
      {attempts.map((attempt, index) => {
        const waitNote = waitNoteOf(attempt);
        return (
          <li key={index} className="flex flex-col gap-0.5 px-3 py-2.5">
            <div className="text-fg-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]/4">
              <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
                Try {index + 1}
              </span>
              <Badge variant={attempt.error === null ? "success" : "destructive"}>
                {attempt.error === null ? "Succeeded" : "Failed"}
              </Badge>
              <span className="tabular-nums">
                {formatDuration(attempt.finishedAt - attempt.startedAt)}
              </span>
              <span className="tabular-nums">{formatDateTime(attempt.startedAt)}</span>
            </div>
            {attempt.error ? (
              <span className="text-fg-secondary text-[13px]/5 tracking-[-0.005em] break-words">
                {attempt.error}
              </span>
            ) : null}
            {waitNote ? (
              <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
                {waitNote}
              </span>
            ) : null}
            {attempt.notRetried ? (
              <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
                {attempt.notRetried}
              </span>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function triesOf(step: StepView) {
  return step.attempts?.length ?? 0;
}

function triesLabelOf(step: StepView) {
  const tries = triesOf(step);
  if (tries < 2) return null;
  return step.status === "success" ? `Worked on try ${tries}` : `Failed ${tries} tries`;
}

type Arrival = {
  name: string;
  status: "arrived" | "skipped" | "failed";
  from: string | null;
  value: JsonValue;
};

const arrivalBadges = {
  arrived: { label: "Arrived", variant: "success" },
  skipped: { label: "Did not arrive", variant: "secondary" },
  failed: { label: "Failed", variant: "destructive" },
} as const;

// A Merge records what reached each of its inputs as { mode, inputs: { name: { status, from, value } } }.
function arrivalsOf(input: JsonValue): Arrival[] {
  if (!input || typeof input !== "object" || Array.isArray(input)) return [];
  const inputs = input.inputs;
  if (typeof input.mode !== "string" || !inputs || typeof inputs !== "object") return [];
  if (Array.isArray(inputs)) return [];
  const arrivals: Arrival[] = [];
  for (const [name, entry] of Object.entries(inputs)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const { status, from } = entry;
    if (status !== "arrived" && status !== "skipped" && status !== "failed") return [];
    arrivals.push({
      name,
      status,
      from: typeof from === "string" ? from : null,
      value: entry.value ?? null,
    });
  }
  return arrivals;
}

function arrivalNoteOf(arrival: Arrival) {
  if (arrival.from === null) return "Nothing is connected";
  if (arrival.status === "failed") return `${arrival.from} failed`;
  if (arrival.status === "skipped") return `The branch from ${arrival.from} was not taken`;
  if (!Array.isArray(arrival.value)) return `From ${arrival.from}`;
  const count = arrival.value.length;
  return `From ${arrival.from}, ${count} ${count === 1 ? "item" : "items"}`;
}

function ArrivalList({ arrivals }: { arrivals: Arrival[] }) {
  return (
    <div className="border-edge-card bg-surface-card flex flex-col rounded-[10px] border-[0.5px] px-3 py-1">
      {arrivals.map((arrival) => (
        <div
          key={arrival.name}
          className="border-edge-row flex items-center gap-2.5 border-b-[0.5px] py-2 last:border-b-0"
        >
          <div className="flex min-w-0 grow flex-col">
            <span className="text-fg-primary truncate font-mono text-[12.5px]/5">
              {arrival.name}
            </span>
            <span className="text-fg-tertiary truncate text-[12.5px]/[18px] tracking-[-0.005em]">
              {arrivalNoteOf(arrival)}
            </span>
          </div>
          <Badge variant={arrivalBadges[arrival.status].variant}>
            {arrivalBadges[arrival.status].label}
          </Badge>
        </div>
      ))}
    </div>
  );
}

function statusLabelOf(step: StepView) {
  if (step.approval?.decision === "rejected") return "Rejected";
  return step.status === "success" ? "Succeeded" : "Failed";
}

export function StepDetails({ step, note }: { step: StepView; note?: string | null }) {
  const tries = triesLabelOf(step);
  const arrivals = arrivalsOf(step.input);
  return (
    <div className="flex flex-col gap-3">
      <div className="text-fg-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]/4">
        <Badge variant={step.status === "success" ? "success" : "destructive"}>
          {statusLabelOf(step)}
        </Badge>
        {tries ? <Badge variant="warning">{tries}</Badge> : null}
        <span className="tabular-nums">{formatDuration(step.finishedAt - step.startedAt)}</span>
        <span className="tabular-nums">{formatDateTime(step.startedAt)}</span>
        {note ? <span>{note}</span> : null}
      </div>
      {step.approval ? <ApprovalNote approval={step.approval} /> : null}
      {step.error ? <ErrorBlock message={step.error} /> : null}
      {step.attempts ? <AttemptList attempts={step.attempts} /> : null}
      {arrivals.length > 0 ? <ArrivalList arrivals={arrivals} /> : null}
      <JsonBlock title="Output" value={step.output} />
      <JsonBlock title="Input" value={step.input} />
    </div>
  );
}
