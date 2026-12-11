import { nodeCatalog } from '@repo/engine/catalog'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeftIcon,
  CheckCircleIcon,
  PencilSimpleIcon,
  StopIcon,
  XCircleIcon,
} from '@phosphor-icons/react'
import { ReactFlowProvider, useEdgesState, useNodesState } from '@xyflow/react'
import { useState } from 'react'

import { RunStatusBadge } from '~/components/app/run-status'
import { Badge } from '~/components/ui/badge'
import { Button } from '~/components/ui/button'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '~/components/ui/resizable'
import { Separator } from '~/components/ui/separator'
import { Spinner } from '~/components/ui/spinner'
import { toast } from '~/components/ui/toast'
import { useRunStream } from '~/hooks/use-run-stream'
import type { RunTrigger } from '~/lib/db/schema'
import { durationOf, formatDateTime, formatDuration } from '~/lib/format'
import type { getRun } from '~/lib/runs/functions'
import { stopRun } from '~/lib/runs/functions'
import { isFinished } from '~/lib/runs/types'
import type { StepView } from '~/lib/runs/types'

import { toFlowEdges, toFlowNodes } from './graph-model'
import type { FlowEdge, FlowNode } from './graph-model'
import { nodeIcons } from './node-icons'
import { nodeStatusesOf, stepsOfNode } from './run-state'
import { ErrorBlock, JsonBlock, StepDetails } from './step-details'
import { WorkflowCanvas } from './workflow-canvas'

export type ReplayRun = Awaited<ReturnType<typeof getRun>>

const triggerLabels: Record<RunTrigger, string> = {
  manual: 'Started by hand',
  webhook: 'Started by a webhook',
  schedule: 'Started by a schedule',
  workflow: 'Started by another workflow',
  mcp: 'Started by an AI agent',
}

function StepRow({
  step,
  node,
  position,
  active,
  related,
  onSelect,
}: {
  step: StepView
  node: FlowNode | undefined
  position: number
  active: boolean
  related: boolean
  onSelect: () => void
}) {
  const Icon = node ? nodeIcons[node.data.nodeType] : null

  return (
    <li>
      <button
        type="button"
        data-active={active}
        data-related={related}
        onClick={onSelect}
        className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[7px] px-2.5 text-left text-[13px]/5 tracking-[-0.005em] text-fg-secondary outline-none transition-colors duration-150 hover:bg-surface-hover hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[related=true]:bg-surface-hover data-[active=true]:bg-surface-raised data-[active=true]:text-fg-primary"
      >
        <span className="w-5 shrink-0 text-right font-mono text-[11.5px]/4 text-fg-faint tabular-nums">
          {position}
        </span>
        {Icon ? <Icon weight="fill" className="size-4 shrink-0 text-fg-tertiary" /> : null}
        <span className="min-w-0 grow truncate">
          {node ? nodeCatalog[node.data.nodeType].label : 'Removed node'}
          {node ? (
            <span className="ms-2 font-mono text-[11.5px]/4 text-fg-muted">
              {node.data.key}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-[12px]/4 text-fg-muted tabular-nums">
          {formatDuration(step.finishedAt - step.startedAt)}
        </span>
        {step.status === 'success' ? (
          <CheckCircleIcon
            weight="fill"
            aria-label="Succeeded"
            className="size-4 shrink-0 text-status-live"
          />
        ) : (
          <XCircleIcon
            weight="fill"
            aria-label="Failed"
            className="size-4 shrink-0 text-status-down"
          />
        )}
      </button>
    </li>
  )
}

function Replay({ data }: { data: ReplayRun }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(
    toFlowNodes(data.graph),
  )
  const [edges, , onEdgesChange] = useEdgesState<FlowEdge>(toFlowEdges(data.graph))
  const [pickedStepId, setPickedStepId] = useState<string | null>(null)
  const stream = useRunStream(data.run.id, { run: data.run, steps: data.steps })
  const run = stream.run ?? data.run
  const steps = stream.steps
  const finished = isFinished(run.status)
  const statuses = nodeStatusesOf(steps, stream.runningNodeIds)
  const selectedNode = nodes.find((node) => node.selected)
  const nodeSteps = selectedNode ? stepsOfNode(steps, selectedNode.id) : []
  const activeStep =
    nodeSteps.find((step) => step.id === pickedStepId) ?? nodeSteps[0]
  const params = { projectSlug: data.projectSlug, workflowId: run.workflowId }

  function selectStep(step: StepView) {
    setPickedStepId(step.id)
    setNodes((existing) =>
      existing.map((node) =>
        node.selected === (node.id === step.nodeId)
          ? node
          : { ...node, selected: node.id === step.nodeId },
      ),
    )
  }

  async function stop() {
    try {
      await stopRun({ data: { runId: run.id } })
    } catch (error) {
      toast.add({
        type: 'error',
        title: 'Couldn’t stop the run',
        description: error instanceof Error ? error.message : 'Something went wrong.',
      })
    }
  }

  return (
    <div className="flex h-svh flex-col bg-surface-main text-fg-secondary">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b-[0.5px] border-edge bg-surface-main px-3">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Back to runs"
            nativeButton={false}
            render={
              <Link
                to="/p/$projectSlug/runs"
                params={{ projectSlug: data.projectSlug }}
                search={{ workflow: run.workflowId }}
              />
            }
          >
            <ArrowLeftIcon />
          </Button>
          <Link
            to="/p/$projectSlug/$workflowId"
            params={params}
            className="truncate rounded-[6px] px-1.5 text-[13px]/7 tracking-[-0.005em] text-fg-tertiary transition-colors duration-150 hover:text-fg-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {data.workflowName}
          </Link>
          <span aria-hidden className="text-[13px]/5 text-fg-faint">
            /
          </span>
          <h1 className="px-1.5 text-[13px]/5 font-medium tracking-[-0.01em] whitespace-nowrap text-fg-primary">
            Run <span className="font-mono text-[12.5px]">{run.id.slice(-8)}</span>
          </h1>
        </div>
        <div className="flex min-w-0 items-center gap-2.5 text-[12px]/4 font-medium whitespace-nowrap text-fg-muted">
          <RunStatusBadge status={run.status} />
          <Badge variant="outline">
            {data.version === null ? 'Draft copy' : `Version ${data.version}`}
          </Badge>
          <span className="truncate">{triggerLabels[run.trigger]}</span>
          <span className="tabular-nums">
            {formatDateTime(run.startedAt ?? run.createdAt)}
          </span>
          <span className="tabular-nums">
            {formatDuration(durationOf(run.startedAt, run.finishedAt))}
          </span>
        </div>
        <div className="ms-auto flex shrink-0 items-center gap-2">
          {finished ? null : (
            <Button variant="secondary" onClick={() => void stop()}>
              <StopIcon weight="fill" data-icon="inline-start" />
              Stop
            </Button>
          )}
          <Button
            nativeButton={false}
            render={<Link to="/p/$projectSlug/$workflowId" params={params} />}
          >
            <PencilSimpleIcon data-icon="inline-start" />
            Open in editor
          </Button>
        </div>
      </header>
      <ResizablePanelGroup orientation="horizontal" className="min-h-0 flex-1">
        <ResizablePanel id="canvas" minSize={320}>
          <div className="relative size-full">
            <WorkflowCanvas
              nodes={nodes}
              edges={edges}
              context={{
                readOnly: true,
                dimIdle: true,
                statuses,
                hasManualTrigger: true,
                onAddNode: () => {},
              }}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
            />
          </div>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel
          id="steps"
          defaultSize={440}
          minSize={340}
          maxSize={760}
          groupResizeBehavior="preserve-pixel-size"
        >
          <aside aria-label="Run steps" className="flex h-full min-w-0 flex-col">
            <div className="flex max-h-[42%] shrink-0 flex-col">
              <h2 className="flex h-10 shrink-0 items-center gap-2 px-4 text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
                Steps
                <span className="text-[12px]/4 font-medium text-fg-muted tabular-nums">
                  {steps.length}
                </span>
                {finished ? null : <Spinner className="size-3.5" />}
              </h2>
              {steps.length > 0 ? (
                <ol className="flex min-h-0 flex-col gap-px overflow-y-auto px-1.5 pb-2">
                  {steps.map((step, index) => (
                    <StepRow
                      key={step.id}
                      step={step}
                      position={index + 1}
                      node={nodes.find((node) => node.id === step.nodeId)}
                      active={step.id === activeStep?.id}
                      related={step.nodeId === selectedNode?.id}
                      onSelect={() => selectStep(step)}
                    />
                  ))}
                </ol>
              ) : (
                <p className="px-4 pb-3 text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary">
                  {finished
                    ? 'No node ran in this run.'
                    : 'Steps appear here as each node finishes.'}
                </p>
              )}
            </div>
            <Separator />
            <div className="flex min-h-0 grow flex-col gap-3 overflow-y-auto p-4">
              {selectedNode ? (
                <>
                  <div className="flex flex-col">
                    <h3 className="text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
                      {nodeCatalog[selectedNode.data.nodeType].label}
                      <span className="ms-2 font-mono text-[12px]/4 font-normal text-fg-muted">
                        {selectedNode.data.key}
                      </span>
                    </h3>
                    {nodeSteps.length > 1 ? (
                      <p className="text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary">
                        Ran {nodeSteps.length} times. Pick a step above to see
                        each one.
                      </p>
                    ) : null}
                  </div>
                  {activeStep ? (
                    <StepDetails step={activeStep} />
                  ) : (
                    <p className="text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary">
                      {statuses.get(selectedNode.id) === 'running'
                        ? 'This node is running.'
                        : finished
                          ? 'This node did not run.'
                          : 'This node has not run yet.'}
                    </p>
                  )}
                </>
              ) : (
                <>
                  {run.error ? <ErrorBlock message={run.error.message} /> : null}
                  <JsonBlock title="Trigger input" value={data.input} />
                  <p className="text-[12.5px]/[18px] tracking-[-0.005em] text-fg-tertiary">
                    Select a node or a step to see what it received and
                    returned.
                  </p>
                </>
              )}
            </div>
          </aside>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}

export function RunReplay({ data }: { data: ReplayRun }) {
  return (
    <ReactFlowProvider>
      <Replay data={data} />
    </ReactFlowProvider>
  )
}
