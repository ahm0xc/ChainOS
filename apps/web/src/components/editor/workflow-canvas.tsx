import "@xyflow/react/dist/base.css";
import { AddIcon } from "@solar-icons/react/outline/add";
import { BroomIcon } from "@solar-icons/react/outline/broom";
import { FullScreenIcon } from "@solar-icons/react/outline/full-screen";
import { MinusIcon } from "@solar-icons/react/outline/minus";
import {
  Background,
  BackgroundVariant,
  Panel,
  ReactFlow,
  useNodesInitialized,
  useReactFlow,
} from "@xyflow/react";
import type {
  IsValidConnection,
  OnConnect,
  OnEdgesChange,
  OnNodeDrag,
  OnNodesChange,
} from "@xyflow/react";
import { useEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";

import { Button } from "~/components/ui/button";
import { ButtonGroup } from "~/components/ui/button-group";

import { NoteNode, SectionNode, VideoNode } from "./annotation-nodes";
import { CanvasContext } from "./canvas-context";
import type { CanvasContextValue } from "./canvas-context";
import type { CanvasNode, FlowEdge } from "./graph-model";
import { WorkflowNode } from "./workflow-node";

const nodeTypes = {
  workflow: WorkflowNode,
  note: NoteNode,
  section: SectionNode,
  video: VideoNode,
};
const deleteKeys = ["Backspace", "Delete"];
const fitViewOptions = { padding: "56px", maxZoom: 1 } as const;

function FitView({
  follow,
  target,
}: {
  follow: boolean;
  target: RefObject<HTMLDivElement | null>;
}) {
  const flow = useReactFlow();
  const initialized = useNodesInitialized();
  const fitted = useRef(false);

  useEffect(() => {
    if (!initialized) return;
    if (!fitted.current) {
      fitted.current = true;
      void flow.fitView(fitViewOptions);
    }
    const element = target.current;
    if (!follow || !element) return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => void flow.fitView(fitViewOptions));
    });
    observer.observe(element);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [flow, follow, initialized, target]);

  return null;
}

function ZoomControls({ onTidy }: { onTidy?: () => void }) {
  const flow = useReactFlow();

  function tidy() {
    onTidy?.();
    requestAnimationFrame(() => void flow.fitView({ ...fitViewOptions, duration: 200 }));
  }

  return (
    <Panel position="bottom-left" className="flex gap-2">
      <ButtonGroup>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Zoom out"
          onClick={() => void flow.zoomOut({ duration: 150 })}
        >
          <MinusIcon />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Zoom in"
          onClick={() => void flow.zoomIn({ duration: 150 })}
        >
          <AddIcon />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label="Fit the workflow in view"
          onClick={() => void flow.fitView({ ...fitViewOptions, duration: 200 })}
        >
          <FullScreenIcon />
        </Button>
      </ButtonGroup>
      {onTidy ? (
        <Button variant="outline" size="icon-sm" aria-label="Tidy up nodes" onClick={tidy}>
          <BroomIcon />
        </Button>
      ) : null}
    </Panel>
  );
}

export function WorkflowCanvas({
  nodes,
  edges,
  context,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onNodeDragStart,
  onNodeDragStop,
  isValidConnection,
  onTidy,
  deletable = true,
  children,
}: {
  nodes: CanvasNode[];
  edges: FlowEdge[];
  context: CanvasContextValue;
  onNodesChange: OnNodesChange<CanvasNode>;
  onEdgesChange: OnEdgesChange<FlowEdge>;
  onConnect?: OnConnect;
  onNodeDragStart?: OnNodeDrag<CanvasNode>;
  onNodeDragStop?: OnNodeDrag<CanvasNode>;
  isValidConnection?: IsValidConnection<FlowEdge>;
  onTidy?: () => void;
  deletable?: boolean;
  children?: ReactNode;
}) {
  const editable = !context.readOnly;
  const wrapper = useRef<HTMLDivElement>(null);

  return (
    <CanvasContext value={context}>
      <div ref={wrapper} className="size-full">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeDragStart={onNodeDragStart}
          onNodeDragStop={onNodeDragStop}
          isValidConnection={isValidConnection}
          nodesDraggable={editable}
          nodesConnectable={editable}
          edgesFocusable={editable}
          edgesReconnectable={false}
          deleteKeyCode={editable && deletable ? deleteKeys : null}
          multiSelectionKeyCode={editable ? "Shift" : null}
          selectionKeyCode={null}
          minZoom={0.25}
          maxZoom={1.5}
          fitView
          fitViewOptions={fitViewOptions}
          className="bg-surface-canvas"
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} />
          <FitView follow={context.readOnly} target={wrapper} />
          <ZoomControls
            onTidy={
              editable && nodes.filter((node) => node.type === "workflow").length > 1
                ? onTidy
                : undefined
            }
          />
          {children}
        </ReactFlow>
      </div>
    </CanvasContext>
  );
}
