import type { WorkflowGraph } from "@repo/engine/graph";
import { ReactFlowProvider, useEdgesState } from "@xyflow/react";
import { cn } from "cn";

import { toFlowEdges } from "~/components/editor/graph-model";
import type { FlowEdge } from "~/components/editor/graph-model";
import { useCanvasNodes } from "~/components/editor/use-canvas-nodes";
import { WorkflowCanvas } from "~/components/editor/workflow-canvas";

function Canvas({ graph }: { graph: WorkflowGraph }) {
  const { canvasNodes, onCanvasNodesChange } = useCanvasNodes(graph);
  const [edges, , onEdgesChange] = useEdgesState<FlowEdge>(toFlowEdges(graph));

  return (
    <WorkflowCanvas
      nodes={canvasNodes}
      edges={edges}
      context={{
        readOnly: true,
        dimIdle: false,
        statuses: new Map(),
        onPickNode: () => {},
      }}
      onNodesChange={onCanvasNodesChange}
      onEdgesChange={onEdgesChange}
      deletable={false}
    />
  );
}

export function TemplateCanvas({ graph, className }: { graph: WorkflowGraph; className?: string }) {
  return (
    <div
      className={cn(
        "border-edge-card bg-surface-canvas h-[360px] overflow-hidden rounded-[10px] border-[0.5px]",
        className,
      )}
    >
      <ReactFlowProvider>
        <Canvas graph={graph} />
      </ReactFlowProvider>
    </div>
  );
}
