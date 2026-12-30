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
import type { StepApproval, StepView } from "~/lib/runs/types";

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

function statusLabelOf(step: StepView) {
  if (step.approval?.decision === "rejected") return "Rejected";
  return step.status === "success" ? "Succeeded" : "Failed";
}

export function StepDetails({ step, note }: { step: StepView; note?: string | null }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="text-fg-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]/4">
        <Badge variant={step.status === "success" ? "success" : "destructive"}>
          {statusLabelOf(step)}
        </Badge>
        <span className="tabular-nums">{formatDuration(step.finishedAt - step.startedAt)}</span>
        <span className="tabular-nums">{formatDateTime(step.startedAt)}</span>
        {note ? <span>{note}</span> : null}
      </div>
      {step.approval ? <ApprovalNote approval={step.approval} /> : null}
      {step.error ? <ErrorBlock message={step.error} /> : null}
      <JsonBlock title="Output" value={step.output} />
      <JsonBlock title="Input" value={step.input} />
    </div>
  );
}
