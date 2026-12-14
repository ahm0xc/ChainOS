import type { JsonValue } from "@repo/engine/graph";

import { Badge } from "#app/components/ui/badge";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "#app/components/ui/code-block";
import { useHighlightedCode } from "#app/hooks/use-highlighted-code";
import { formatDateTime, formatDuration } from "#shared/format.ts";
import type { StepView } from "#shared/runs/types.ts";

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

export function StepDetails({ step }: { step: StepView }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="text-fg-muted flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px]/4">
        <Badge variant={step.status === "success" ? "success" : "destructive"}>
          {step.status === "success" ? "Succeeded" : "Failed"}
        </Badge>
        <span className="tabular-nums">{formatDuration(step.finishedAt - step.startedAt)}</span>
        <span className="tabular-nums">{formatDateTime(step.startedAt)}</span>
      </div>
      {step.error ? <ErrorBlock message={step.error} /> : null}
      <JsonBlock title="Output" value={step.output} />
      <JsonBlock title="Input" value={step.input} />
    </div>
  );
}
