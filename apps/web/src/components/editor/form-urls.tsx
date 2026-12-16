import { StationIcon } from "@solar-icons/react/outline/station";

import { Button } from "~/components/ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
} from "~/components/ui/code-block";
import { Spinner } from "~/components/ui/spinner";
import { useOrigin } from "~/hooks/use-origin";

function UrlRow({ label, help, url }: { label: string; help: string; url: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-fg-primary text-[13px]/5 font-medium tracking-[-0.01em]">{label}</span>
      <CodeBlock size="sm">
        <CodeBlockActions>
          <CodeBlockCopyButton value={url} aria-label={`Copy the ${label.toLowerCase()}`} />
        </CodeBlockActions>
        <CodeBlockContent className="pe-10">
          <CodeBlockLine>{url}</CodeBlockLine>
        </CodeBlockContent>
      </CodeBlock>
      <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">{help}</span>
    </div>
  );
}

export function FormUrls({
  token,
  listening,
  canListen,
  onListen,
  onCancelListen,
}: {
  token: string | undefined;
  listening: boolean;
  canListen: boolean;
  onListen: () => void;
  onCancelListen: () => void;
}) {
  const origin = useOrigin();

  if (!token) {
    return (
      <p className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
        The form address appears here once the workflow is saved.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <UrlRow
        label="Form URL"
        help="Anyone with this link can fill in the form. Submissions run the published workflow while it is turned on."
        url={`${origin}/f/${token}`}
      />
      <UrlRow
        label="Test form URL"
        help="A submission runs this draft once, while you are listening for a test."
        url={`${origin}/f/test/${token}`}
      />
      {listening ? (
        <Button variant="secondary" className="self-start" onClick={onCancelListen}>
          <Spinner className="text-current" />
          Stop listening
        </Button>
      ) : (
        <Button variant="secondary" className="self-start" disabled={!canListen} onClick={onListen}>
          <StationIcon data-icon="inline-start" />
          Listen for test submission
        </Button>
      )}
    </div>
  );
}
