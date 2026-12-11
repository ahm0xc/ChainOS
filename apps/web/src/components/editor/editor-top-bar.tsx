import { Link } from '@tanstack/react-router'
import {
  ArrowLeftIcon,
  BroadcastIcon,
  CaretDownIcon,
  ClockCounterClockwiseIcon,
  PlayIcon,
  StopIcon,
} from '@phosphor-icons/react'
import { useState } from 'react'

import { RunStatusBadge } from '~/components/app/run-status'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '~/components/ui/dropdown-menu'
import { Input } from '~/components/ui/input'
import { Label } from '~/components/ui/label'
import { Spinner } from '~/components/ui/spinner'
import { Switch } from '~/components/ui/switch'
import type { SaveStatus } from '~/hooks/use-autosave'
import type { RunView } from '~/lib/runs/types'
import { isFinished } from '~/lib/runs/types'

const saveLabels: Record<SaveStatus, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  unsaved: 'Not saved',
  conflict: 'Autosave stopped',
}

export type TriggerOption = {
  nodeId: string
  key: string
  type: 'manual_trigger' | 'webhook_trigger'
}

function NameField({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [draft, setDraft] = useState(name)

  function commit() {
    const next = draft.trim()
    if (!next) {
      setDraft(name)
      return
    }
    if (next !== name) onRename(next)
  }

  return (
    <Input
      aria-label="Workflow name"
      value={draft}
      maxLength={80}
      className="h-7 w-auto max-w-72 min-w-24 field-sizing-content border-transparent bg-transparent px-1.5 font-medium tracking-[-0.01em] shadow-none hover:border-edge-field focus-visible:bg-surface-field"
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
        if (event.key === 'Escape') setDraft(name)
      }}
    />
  )
}

function PublishState({
  version,
  hasChanges,
}: {
  version: number | null
  hasChanges: boolean
}) {
  if (version === null) return <Badge variant="outline">Draft</Badge>
  if (hasChanges) return <Badge variant="warning">Unpublished changes</Badge>
  return <Badge variant="secondary">Published v{version}</Badge>
}

function RunControl({
  triggers,
  busy,
  onRun,
  onListen,
}: {
  triggers: TriggerOption[]
  busy: boolean
  onRun: (nodeId: string) => void
  onListen: (nodeId: string) => void
}) {
  const [only] = triggers

  if (triggers.length <= 1 && only?.type !== 'webhook_trigger') {
    return (
      <Button
        variant="secondary"
        disabled={busy || !only}
        onClick={() => only && onRun(only.nodeId)}
      >
        <PlayIcon weight="fill" data-icon="inline-start" />
        Run
      </Button>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="secondary" disabled={busy}>
            <PlayIcon weight="fill" data-icon="inline-start" />
            Run
            <CaretDownIcon data-icon="inline-end" className="size-3 text-fg-muted" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuGroup>
          {triggers.map((trigger) => (
            <DropdownMenuItem key={trigger.nodeId} onClick={() => onRun(trigger.nodeId)}>
              <PlayIcon weight="fill" />
              <span className="truncate">
                Run from <span className="font-mono text-[12.5px]">{trigger.key}</span>
              </span>
            </DropdownMenuItem>
          ))}
          {triggers
            .filter((trigger) => trigger.type === 'webhook_trigger')
            .map((trigger) => (
              <DropdownMenuItem
                key={`listen-${trigger.nodeId}`}
                onClick={() => onListen(trigger.nodeId)}
              >
                <BroadcastIcon weight="fill" />
                <span className="truncate">
                  Listen for a test request on{' '}
                  <span className="font-mono text-[12.5px]">{trigger.key}</span>
                </span>
              </DropdownMenuItem>
            ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function EditorTopBar({
  workflowId,
  projectSlug,
  projectName,
  name,
  saveStatus,
  published,
  hasUnpublishedChanges,
  isActive,
  triggers,
  run,
  runId,
  starting,
  listening,
  publishing,
  onRename,
  onActiveChange,
  onRun,
  onListen,
  onCancelListen,
  onStop,
  onPublish,
}: {
  workflowId: string
  projectSlug: string
  projectName: string
  name: string
  saveStatus: SaveStatus
  published: { version: number | null } | null
  hasUnpublishedChanges: boolean
  isActive: boolean
  triggers: TriggerOption[]
  run: RunView | null
  runId: string | null
  starting: boolean
  listening: boolean
  publishing: boolean
  onRename: (name: string) => void
  onActiveChange: (isActive: boolean) => void
  onRun: (nodeId: string) => void
  onListen: (nodeId: string) => void
  onCancelListen: () => void
  onStop: () => void
  onPublish: () => void
}) {
  const isPublished = published !== null
  const runInProgress = runId !== null && (run === null || !isFinished(run.status))

  return (
    <header className="flex h-12 shrink-0 items-center gap-3 border-b-[0.5px] border-edge bg-surface-main px-3">
      <div className="flex min-w-0 items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Back to ${projectName}`}
          nativeButton={false}
          render={<Link to="/p/$projectSlug" params={{ projectSlug }} />}
        >
          <ArrowLeftIcon />
        </Button>
        <Link
          to="/p/$projectSlug"
          params={{ projectSlug }}
          className="truncate rounded-[6px] px-1.5 text-[13px]/7 tracking-[-0.005em] text-fg-tertiary transition-colors duration-150 hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {projectName}
        </Link>
        <span aria-hidden className="text-[13px]/5 text-fg-faint">
          /
        </span>
        <NameField key={name} name={name} onRename={onRename} />
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        <PublishState
          version={published ? (published.version ?? 1) : null}
          hasChanges={hasUnpublishedChanges}
        />
        <span
          aria-live="polite"
          data-status={saveStatus}
          className="text-[12px]/4 font-medium text-fg-muted data-[status=conflict]:text-status-down data-[status=unsaved]:text-status-pending"
        >
          {saveLabels[saveStatus]}
        </span>
        {saveStatus === 'conflict' ? (
          <Button variant="secondary" size="xs" onClick={() => window.location.reload()}>
            Reload
          </Button>
        ) : null}
      </div>
      <div className="ms-auto flex shrink-0 items-center gap-2">
        {listening ? (
          <Button variant="ghost" onClick={onCancelListen}>
            <Spinner />
            Listening for a request
          </Button>
        ) : null}
        {runId ? (
          <div className="flex items-center gap-2">
            {run ? (
              <RunStatusBadge status={run.status} />
            ) : (
              <Badge variant="warning">Starting</Badge>
            )}
            <Button
              variant="link"
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to="/p/$projectSlug/$workflowId/runs/$runId"
                  params={{ projectSlug, workflowId, runId }}
                />
              }
            >
              View run
            </Button>
            {runInProgress ? (
              <Button variant="secondary" onClick={onStop}>
                <StopIcon weight="fill" data-icon="inline-start" />
                Stop
              </Button>
            ) : null}
          </div>
        ) : null}
        <Button
          variant="ghost"
          nativeButton={false}
          render={
            <Link
              to="/p/$projectSlug/runs"
              params={{ projectSlug }}
              search={{ workflow: workflowId }}
            />
          }
        >
          <ClockCounterClockwiseIcon data-icon="inline-start" />
          Runs
        </Button>
        <div className="flex items-center gap-2 px-1">
          <Switch
            id="workflow-active"
            checked={isActive}
            disabled={!isPublished}
            onCheckedChange={onActiveChange}
          />
          <Label htmlFor="workflow-active" className="font-normal text-fg-secondary">
            Active
          </Label>
        </div>
        <RunControl
          triggers={triggers}
          busy={starting || listening || runInProgress}
          onRun={onRun}
          onListen={onListen}
        />
        <Button disabled={publishing} onClick={onPublish}>
          {publishing ? <Spinner className="text-current" /> : null}
          Publish
        </Button>
      </div>
    </header>
  )
}
