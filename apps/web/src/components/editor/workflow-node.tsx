import { defaultHandle } from '@repo/engine/graph'
import type { OutputHandle } from '@repo/engine/plugins'
import { outputHandlesOf } from '@repo/engine/registry'
import { CheckCircleIcon, PlusIcon, XCircleIcon } from '@phosphor-icons/react'
import {
  Handle,
  Position,
  useNodeConnections,
  useUpdateNodeInternals,
} from '@xyflow/react'
import type { NodeProps } from '@xyflow/react'
import { useEffect } from 'react'

import { Button } from '~/components/ui/button'
import { Spinner } from '~/components/ui/spinner'

import { AddNodeMenu } from './add-node-menu'
import { useCanvas } from './canvas-context'
import type { FlowNode } from './graph-model'
import { nodeViewOf } from './node-icons'
import type { NodeRunStatus } from './run-state'

const headerHandleStyle = { top: 26 }

function StatusMark({ status }: { status: NodeRunStatus | undefined }) {
  if (status === 'running') return <Spinner className="size-4 text-status-deploying" />
  if (status === 'success') {
    return (
      <CheckCircleIcon
        weight="fill"
        aria-label="Succeeded"
        className="size-4 shrink-0 text-status-live"
      />
    )
  }
  if (status === 'error') {
    return (
      <XCircleIcon
        weight="fill"
        aria-label="Failed"
        className="size-4 shrink-0 text-status-down"
      />
    )
  }
  return null
}

function SourceHandle({ nodeId, handleId }: { nodeId: string; handleId: string }) {
  const canvas = useCanvas()
  const connections = useNodeConnections({
    id: nodeId,
    handleType: 'source',
    handleId,
  })

  return (
    <>
      <Handle
        id={handleId}
        type="source"
        position={Position.Right}
        isConnectable={!canvas.readOnly}
      />
      {canvas.readOnly ? null : (
        <div
          data-connected={connections.length > 0}
          className="nodrag nopan absolute top-1/2 left-full -translate-y-1/2 pl-3 transition-opacity duration-150 data-[connected=true]:opacity-0 group-hover/node:opacity-100 has-data-popup-open:opacity-100 focus-within:opacity-100"
        >
          <AddNodeMenu
            side="right"
            align="center"
            includeTriggers={false}
            hasManualTrigger={canvas.hasManualTrigger}
            installedPlugins={canvas.installedPlugins}
            onPick={(type) => canvas.onAddNode(type, { nodeId, handleId })}
            trigger={
              <Button
                variant="outline"
                size="icon-xs"
                aria-label="Add a node after this one"
                className="size-5 rounded-full"
              >
                <PlusIcon weight="bold" />
              </Button>
            }
          />
        </div>
      )}
    </>
  )
}

function BranchRow({ nodeId, handle }: { nodeId: string; handle: OutputHandle }) {
  return (
    <div className="relative flex h-7 items-center justify-end px-2.5">
      <span className="truncate text-[12px]/4 font-medium text-fg-tertiary">
        {handle.label}
      </span>
      <SourceHandle nodeId={nodeId} handleId={handle.id} />
    </div>
  )
}

export function WorkflowNode({ id, data, selected }: NodeProps<FlowNode>) {
  const canvas = useCanvas()
  const updateNodeInternals = useUpdateNodeInternals()
  const view = nodeViewOf(data.nodeType)
  const Icon = view.Icon
  const handles = outputHandlesOf(data.nodeType, data.config)
  const branches = handles.filter((handle) => handle.label !== null)
  const handleIds = handles.map((handle) => handle.id).join(' ')
  const status = canvas.statuses.get(id)

  useEffect(() => {
    updateNodeInternals(id)
  }, [handleIds, id, updateNodeInternals])

  return (
    <div
      data-selected={selected}
      data-status={status ?? 'idle'}
      data-dim={canvas.dimIdle && !status}
      data-unavailable={view.definition === null}
      className="group/node relative w-56 rounded-[10px] border-[0.5px] border-edge-card bg-surface-card shadow-card transition-[border-color,box-shadow,opacity] duration-150 data-[dim=true]:opacity-55 data-[status=error]:border-status-down/60 data-[unavailable=true]:border-status-down/60 data-[status=running]:border-status-deploying/60 data-[selected=true]:border-brand data-[selected=true]:ring-[3px] data-[selected=true]:ring-ring/20"
    >
      {status === 'running' ? <span aria-hidden className="node-beam" /> : null}
      {view.isTrigger ? null : (
        <Handle
          type="target"
          position={Position.Left}
          isConnectable={!canvas.readOnly}
          style={headerHandleStyle}
        />
      )}
      <div className="relative flex items-center gap-2.5 p-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[8px] border-[0.5px] border-edge-tile bg-surface-tile text-fg-secondary shadow-tile">
          <Icon weight="fill" className="size-4" />
        </span>
        <div className="flex min-w-0 grow flex-col">
          <span className="truncate text-[13px]/5 font-medium tracking-[-0.01em] text-fg-primary">
            {view.label}
          </span>
          <span className="truncate font-mono text-[11.5px]/4 text-fg-muted">
            {data.key}
          </span>
        </div>
        <StatusMark status={status} />
        {branches.length === 0 ? (
          <SourceHandle nodeId={id} handleId={defaultHandle} />
        ) : null}
      </div>
      {branches.length > 0 ? (
        <div className="flex flex-col border-t-[0.5px] border-edge-row py-1">
          {branches.map((handle) => (
            <BranchRow key={handle.id} nodeId={id} handle={handle} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
