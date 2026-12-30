import { defaultHandle } from "@repo/engine/graph";
import type { InputHandle, OutputHandle } from "@repo/engine/plugins";
import { inputHandlesOf, installedPluginField, nodeHandlesOf } from "@repo/engine/registry";
import { CheckCircleIcon as CheckCircleBoldIcon } from "@solar-icons/react/bold/check-circle";
import { CloseCircleIcon as CloseCircleBoldIcon } from "@solar-icons/react/bold/close-circle";
import { HourglassIcon as HourglassBoldIcon } from "@solar-icons/react/bold/hourglass";
import { AddIcon } from "@solar-icons/react/outline/add";
import { Handle, Position, useNodeConnections, useUpdateNodeInternals } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import { useEffect } from "react";

import { NodeGlyph } from "~/components/app/plugin-logo";
import { Button } from "~/components/ui/button";
import { Spinner } from "~/components/ui/spinner";

import { useCanvas } from "./canvas-context";
import type { FlowNode } from "./graph-model";
import { nodeViewOf } from "./node-icons";
import type { NodeRunStatus } from "./run-state";

const headerHandleStyle = { top: 26 };

function StatusMark({ status }: { status: NodeRunStatus | undefined }) {
  if (status === "running") return <Spinner className="text-status-deploying size-4" />;
  if (status === "waiting") {
    return (
      <HourglassBoldIcon aria-label="Waiting" className="text-status-pending size-4 shrink-0" />
    );
  }
  if (status === "success") {
    return (
      <CheckCircleBoldIcon aria-label="Succeeded" className="text-status-live size-4 shrink-0" />
    );
  }
  if (status === "error") {
    return <CloseCircleBoldIcon aria-label="Failed" className="text-status-down size-4 shrink-0" />;
  }
  return null;
}

function SourceHandle({ nodeId, handleId }: { nodeId: string; handleId: string }) {
  const canvas = useCanvas();
  const connections = useNodeConnections({
    id: nodeId,
    handleType: "source",
    handleId,
  });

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
          className="nodrag nopan absolute top-1/2 left-full -translate-y-1/2 pl-3 transition-opacity duration-150 group-hover/node:opacity-100 focus-within:opacity-100 data-[connected=true]:opacity-0"
        >
          <Button
            variant="outline"
            size="icon-xs"
            aria-label="Add a node after this one"
            className="size-5 rounded-full"
            onClick={(event) => {
              event.stopPropagation();
              canvas.onPickNode({ nodeId, handleId });
            }}
          >
            <AddIcon />
          </Button>
        </div>
      )}
    </>
  );
}

function BranchRow({ nodeId, handle }: { nodeId: string; handle: OutputHandle }) {
  return (
    <div className="relative flex h-7 items-center justify-end px-2.5">
      <span className="text-fg-tertiary truncate text-[12px]/4 font-medium">{handle.label}</span>
      <SourceHandle nodeId={nodeId} handleId={handle.id} />
    </div>
  );
}

function InputRow({ handle }: { handle: InputHandle }) {
  const canvas = useCanvas();
  return (
    <div className="relative flex h-7 items-center px-2.5">
      <Handle
        id={handle.id}
        type="target"
        position={Position.Left}
        isConnectable={!canvas.readOnly}
      />
      <span className="text-fg-tertiary truncate font-mono text-[11.5px]/4">{handle.label}</span>
    </div>
  );
}

export function WorkflowNode({ id, data, selected }: NodeProps<FlowNode>) {
  const canvas = useCanvas();
  const updateNodeInternals = useUpdateNodeInternals();
  const view = nodeViewOf(data.nodeType);
  const handles = nodeHandlesOf({
    type: data.nodeType,
    config: data.config,
    onError: data.onError,
  });
  const inputs = inputHandlesOf(data.nodeType, data.config);
  const branches = handles.filter((handle) => handle.label !== null);
  const handleIds = [...inputs, ...handles].map((handle) => handle.id).join(" ");
  const status = canvas.statuses.get(id);
  const pluginValue = data.config[installedPluginField];
  const needsSetup =
    Boolean(view.definition?.install) && (typeof pluginValue !== "string" || pluginValue === "");

  useEffect(() => {
    updateNodeInternals(id);
  }, [handleIds, id, updateNodeInternals]);

  return (
    <div
      data-selected={selected}
      data-status={status ?? "idle"}
      data-dim={canvas.dimIdle && !status}
      data-unavailable={view.definition === null}
      data-needs-setup={needsSetup}
      className="group/node border-edge-card bg-surface-card shadow-card data-[status=error]:border-status-down/60 data-[unavailable=true]:border-status-down/60 data-[needs-setup=true]:border-status-pending/60 data-[status=running]:border-status-deploying/60 data-[status=waiting]:border-status-pending/60 data-[selected=true]:border-brand data-[selected=true]:ring-ring/20 relative w-56 rounded-[10px] border-[0.5px] transition-[border-color,box-shadow,opacity] duration-150 data-[dim=true]:opacity-55 data-[selected=true]:ring-[3px]"
    >
      {status === "running" ? <span aria-hidden className="node-beam" /> : null}
      {view.isTrigger || inputs.length > 0 ? null : (
        <Handle
          type="target"
          position={Position.Left}
          isConnectable={!canvas.readOnly}
          style={headerHandleStyle}
        />
      )}
      <div className="relative flex items-center gap-2.5 p-2.5">
        <span className="border-edge-tile bg-surface-tile text-fg-secondary shadow-tile flex size-8 shrink-0 items-center justify-center rounded-[8px] border-[0.5px]">
          <NodeGlyph definition={view.definition} className="size-[18px]" />
        </span>
        <div className="flex min-w-0 grow flex-col">
          <span className="text-fg-primary truncate text-[13px]/5 font-medium tracking-[-0.01em]">
            {view.label}
          </span>
          <span className="text-fg-muted truncate font-mono text-[11.5px]/4">{data.key}</span>
        </div>
        {needsSetup ? (
          <span className="text-status-pending shrink-0 text-[11px]/4 font-medium">
            Needs setup
          </span>
        ) : null}
        <StatusMark status={status} />
        {branches.length === 0 ? <SourceHandle nodeId={id} handleId={defaultHandle} /> : null}
      </div>
      {inputs.length > 0 ? (
        <div className="border-edge-row flex flex-col border-t-[0.5px] py-1">
          {inputs.map((handle) => (
            <InputRow key={handle.id} handle={handle} />
          ))}
        </div>
      ) : null}
      {branches.length > 0 ? (
        <div className="border-edge-row flex flex-col border-t-[0.5px] py-1">
          {branches.map((handle) => (
            <BranchRow key={handle.id} nodeId={id} handle={handle} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
