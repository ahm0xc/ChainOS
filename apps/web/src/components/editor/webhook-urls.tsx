import { BroadcastIcon } from '@phosphor-icons/react'

import { Button } from '~/components/ui/button'
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockLine,
} from '~/components/ui/code-block'
import { Spinner } from '~/components/ui/spinner'
import { useOrigin } from '~/hooks/use-origin'

function UrlRow({ label, help, url }: { label: string; help: string; url: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
        {label}
      </span>
      <CodeBlock size="sm">
        <CodeBlockActions>
          <CodeBlockCopyButton value={url} aria-label={`Copy the ${label.toLowerCase()}`} />
        </CodeBlockActions>
        <CodeBlockContent className="pe-10">
          <CodeBlockLine>{url}</CodeBlockLine>
        </CodeBlockContent>
      </CodeBlock>
      <span className="text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary">
        {help}
      </span>
    </div>
  )
}

export function WebhookUrls({
  token,
  listening,
  canListen,
  onListen,
  onCancelListen,
}: {
  token: string | undefined
  listening: boolean
  canListen: boolean
  onListen: () => void
  onCancelListen: () => void
}) {
  const origin = useOrigin()

  if (!token) {
    return (
      <p className="text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary">
        The webhook address appears here once the workflow is saved.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <UrlRow
        label="Production URL"
        help="Runs the published workflow while it is turned on."
        url={`${origin}/api/hooks/${token}`}
      />
      <UrlRow
        label="Test URL"
        help="Runs this draft once, while you are listening for a test request."
        url={`${origin}/api/hooks/test/${token}`}
      />
      {listening ? (
        <Button variant="secondary" className="self-start" onClick={onCancelListen}>
          <Spinner className="text-current" />
          Stop listening
        </Button>
      ) : (
        <Button
          variant="secondary"
          className="self-start"
          disabled={!canListen}
          onClick={onListen}
        >
          <BroadcastIcon data-icon="inline-start" />
          Listen for test request
        </Button>
      )}
    </div>
  )
}
