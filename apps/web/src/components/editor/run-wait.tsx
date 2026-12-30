import { CheckCircleIcon as CheckCircleBoldIcon } from "@solar-icons/react/bold/check-circle";
import { CloseCircleIcon as CloseCircleBoldIcon } from "@solar-icons/react/bold/close-circle";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
} from "~/components/ui/code-block";
import { Field, FieldLabel } from "~/components/ui/field";
import { Spinner } from "~/components/ui/spinner";
import { Textarea } from "~/components/ui/textarea";
import { toast } from "~/components/ui/toast";
import type { RunWait } from "~/hooks/use-run-wait";
import { formatDateTime } from "~/lib/format";
import { decideApproval } from "~/lib/runs/functions";
import { approvalReasonMax } from "~/lib/runs/types";

import { AttemptList, JsonBlock } from "./step-details";

type Approval = NonNullable<RunWait["approval"]>;
type Decision = "approve" | "reject";

function summaryOf(wait: RunWait) {
  if (wait.kind === "time") {
    return wait.until === null ? "Waiting." : `Waiting until ${formatDateTime(wait.until)}.`;
  }
  if (wait.kind === "webhook") {
    const method = wait.method === "ANY" || !wait.method ? "a" : `a ${wait.method}`;
    return `Waiting for ${method} request to this address.`;
  }
  if (wait.kind === "form") return "Waiting for someone to submit this form.";
  if (wait.kind === "approval") {
    return `The agent wants to call ${wait.approval?.tool ?? "a tool"}. It runs only if you approve.`;
  }
  if (wait.kind === "retry" && wait.retry) {
    const failed = wait.retry.attempts.length;
    const next =
      wait.until === null ? "" : ` Try ${failed + 1} starts at ${formatDateTime(wait.until)}.`;
    return `Try ${failed} of ${wait.retry.maxTries} failed.${next}`;
  }
  return `Waiting for a workflow it called to finish, in run ${wait.childRunId?.slice(-8) ?? ""}.`;
}

function givesUpNoteOf(wait: RunWait) {
  if (wait.kind === "time" || wait.kind === "retry" || wait.until === null) return null;
  const time = formatDateTime(wait.until);
  return wait.kind === "approval"
    ? `If nobody answers by ${time}, the call is rejected.`
    : `If nothing arrives by ${time}, the run goes on without it.`;
}

function ApprovalForm({
  runId,
  approval,
  onDecided,
}: {
  runId: string;
  approval: Approval;
  onDecided?: () => void;
}) {
  const reason = useRef<HTMLTextAreaElement>(null);
  const [deciding, setDeciding] = useState<Decision | null>(null);

  async function decide(decision: Decision) {
    setDeciding(decision);
    try {
      await decideApproval({
        data: {
          runId,
          approvalId: approval.id,
          decision,
          reason: reason.current?.value.trim() || undefined,
        },
      });
      onDecided?.();
    } catch (error) {
      setDeciding(null);
      toast.add({
        type: "error",
        title: decision === "approve" ? "Couldn’t approve the call" : "Couldn’t reject the call",
        description: error instanceof Error ? error.message : "Something went wrong.",
      });
    }
  }

  return (
    <div className="flex flex-col gap-3 pt-1.5">
      <JsonBlock title="Arguments" value={approval.args} />
      <Field>
        <FieldLabel htmlFor={`${approval.id}-reason`}>Reason</FieldLabel>
        <Textarea
          ref={reason}
          id={`${approval.id}-reason`}
          rows={2}
          maxLength={approvalReasonMax}
          disabled={deciding !== null}
          placeholder="Optional. The agent reads it when you reject."
        />
      </Field>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          disabled={deciding !== null}
          onClick={() => void decide("approve")}
        >
          {deciding === "approve" ? (
            <Spinner data-icon="inline-start" className="text-current" />
          ) : (
            <CheckCircleBoldIcon data-icon="inline-start" />
          )}
          Approve
        </Button>
        <Button
          variant="secondary"
          disabled={deciding !== null}
          onClick={() => void decide("reject")}
        >
          {deciding === "reject" ? (
            <Spinner data-icon="inline-start" className="text-current" />
          ) : (
            <CloseCircleBoldIcon data-icon="inline-start" />
          )}
          Reject
        </Button>
      </div>
    </div>
  );
}

export function RunWaitNotice({
  wait,
  runId,
  onDecided,
}: {
  wait: RunWait;
  runId: string;
  onDecided?: () => void;
}) {
  const url = wait.resumeUrl ?? wait.resumeFormUrl;
  const givesUp = givesUpNoteOf(wait);

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">
        {summaryOf(wait)}
      </span>
      {url ? (
        <CodeBlock size="sm">
          <CodeBlockActions>
            <CodeBlockCopyButton value={url} aria-label="Copy the address" />
          </CodeBlockActions>
          <CodeBlockContent className="pe-10">
            <CodeBlockLine>{url}</CodeBlockLine>
          </CodeBlockContent>
        </CodeBlock>
      ) : null}
      {wait.approval ? (
        <ApprovalForm
          key={wait.approval.id}
          runId={runId}
          approval={wait.approval}
          onDecided={onDecided}
        />
      ) : null}
      {wait.retry ? <AttemptList attempts={wait.retry.attempts} /> : null}
      {givesUp ? (
        <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">{givesUp}</span>
      ) : null}
    </div>
  );
}
