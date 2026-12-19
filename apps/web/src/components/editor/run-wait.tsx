import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
} from "~/components/ui/code-block";
import type { RunWait } from "~/hooks/use-run-wait";
import { formatDateTime } from "~/lib/format";

function summaryOf(wait: RunWait) {
  if (wait.kind === "time") {
    return wait.until === null ? "Waiting." : `Waiting until ${formatDateTime(wait.until)}.`;
  }
  if (wait.kind === "webhook") {
    const method = wait.method === "ANY" || !wait.method ? "a" : `a ${wait.method}`;
    return `Waiting for ${method} request to this address.`;
  }
  if (wait.kind === "form") return "Waiting for someone to submit this form.";
  return `Waiting for a workflow it called to finish, in run ${wait.childRunId?.slice(-8) ?? ""}.`;
}

export function RunWaitNotice({ wait }: { wait: RunWait }) {
  const url = wait.resumeUrl ?? wait.resumeFormUrl;
  const givesUp = wait.kind !== "time" && wait.until !== null;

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
      {givesUp ? (
        <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
          If nothing arrives by {formatDateTime(wait.until!)}, the run goes on without it.
        </span>
      ) : null}
    </div>
  );
}
